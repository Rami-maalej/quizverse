package com.ramimaalej.quizverse;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.NetworkInterface;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

import fi.iki.elonen.NanoHTTPD;

/**
 * Embedded Quizverse game server that runs inside the phone APK.
 * Implements the same REST + polling protocol as server/index.ts:
 *   GET  /api/info, /api/quizzes..., /api/question-bank..., /api/results,
 *        /api/reports/:pin, /api/reports.csv, /api/poll
 *   POST /api/action  {event, payload, token}
 * Storage is a single JSON file on the device.
 */
public class QuizServer extends NanoHTTPD {

    /** Serves the static web app (APK assets or dist folder) so browsers can join. */
    public interface AssetProvider { byte[] read(String relPath); }

    private final File dbFile;
    private final AssetProvider assets;
    private final Object lock = new Object();
    private final Map<String, Game> games = new HashMap<>();
    private final ScheduledExecutorService scheduler = Executors.newSingleThreadScheduledExecutor();
    private final SecureRandom random = new SecureRandom();
    private JSONObject db;

    static class Player {
        String token, name, sid;
        int avatar = 0, score = 0, streak = 0, gained = 0;
        boolean online = true, hasAnswer = false, correct = false;
        int storedPts = 0;
        int choice = -1;
        String typed = null;
        Boolean correctFlag = null;
    }

    static class Game {
        String pin, title, mode, hostToken, hostSid;
        int quizId, qi = -1;
        JSONArray qs;
        phaseHolder phase = phaseHolder.LOBBY;
        long endsAt = 0;
        Map<String, Player> players = new LinkedHashMap<>();
    }

    enum phaseHolder { LOBBY, QUESTION, REVEAL, FINAL }

    public QuizServer(int port, File dbFile) throws IOException {
        this(port, dbFile, null);
    }

    public QuizServer(int port, File dbFile, AssetProvider assets) throws IOException {
        super(port);
        this.dbFile = dbFile;
        this.assets = assets;
        load();
        seedIfEmpty();
    }

    // ---------- persistence ----------
    private synchronized void load() {
        db = freshDb();
        try {
            if (dbFile != null && dbFile.exists() && dbFile.length() > 0) {
                byte[] bytes = java.nio.file.Files.readAllBytes(dbFile.toPath());
                JSONObject parsed = new JSONObject(new String(bytes, StandardCharsets.UTF_8));
                for (String k : new String[]{"quizzes", "bank", "results", "answers"}) {
                    if (parsed.has(k) && !parsed.isNull(k)) db.put(k, parsed.get(k));
                }
                for (String k : new String[]{"nextQuizId", "nextBankId", "nextResultId", "nextAnswerId"}) {
                    if (parsed.has(k)) db.put(k, parsed.optInt(k, db.optInt(k, 1)));
                }
            }
        } catch (Exception ignored) { db = freshDb(); }
    }

    private JSONObject freshDb() {
        JSONObject d = new JSONObject();
        try {
            d.put("quizzes", new JSONArray()); d.put("bank", new JSONArray());
            d.put("results", new JSONArray()); d.put("answers", new JSONArray());
            d.put("nextQuizId", 1); d.put("nextBankId", 1); d.put("nextResultId", 1); d.put("nextAnswerId", 1);
        } catch (JSONException ignored) {}
        return d;
    }

    private void save() {
        try {
            if (dbFile == null) return;
            File parent = dbFile.getParentFile();
            if (parent != null) parent.mkdirs();
            try (FileOutputStream out = new FileOutputStream(dbFile)) {
                out.write(db.toString().getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) {}
    }

    private JSONArray arr(String key) { return db.optJSONArray(key) != null ? db.optJSONArray(key) : new JSONArray(); }

    private void seedIfEmpty() {
        synchronized (lock) {
            if (arr("quizzes").length() > 0) return;
            try {
                JSONArray qs = new JSONArray();
                qs.put(normalize(qObj("Which planet has the most moons?", new String[]{"Mars", "Saturn", "Venus", "Mercury"}, 1, 15)));
                qs.put(normalize(qObj("What is 12 × 12?", new String[]{"124", "132", "144", "156"}, 2, 10)));
                qs.put(normalize(qObj("Which ocean is the largest?", new String[]{"Atlantic", "Indian", "Arctic", "Pacific"}, 3, 15)));
                qs.put(normalize(qObj("HTML stands for…", new String[]{"HyperText Markup Language", "High Transfer Mail Link", "Home Tool Markup Logic", "Hyper Tab Mode Language"}, 0, 20)));
                JSONObject quiz = new JSONObject();
                quiz.put("id", nextId("nextQuizId")); quiz.put("title", "Warm-up: General Knowledge"); quiz.put("mode", "speed"); quiz.put("professor", ""); quiz.put("questions", qs);
                arr("quizzes").put(quiz); save();
            } catch (JSONException ignored) {}
        }
    }

    private JSONObject qObj(String text, String[] options, int correct, int limit) throws JSONException {
        JSONObject q = new JSONObject();
        q.put("text", text);
        JSONArray a = new JSONArray(); for (String o : options) a.put(o);
        q.put("options", a); q.put("correct", correct); q.put("limit", limit);
        return q;
    }

    private int nextId(String key) {
        int v = db.optInt(key, 1);
        try { db.put(key, v + 1); } catch (JSONException ignored) {}
        return v;
    }

    // ---------- question helpers (mirror src/quizTypes.ts) ----------
    static JSONObject normalize(JSONObject raw) {
        JSONObject out = new JSONObject();
        try {
            String type = raw == null ? "quiz" : raw.optString("type", "quiz");
            if (!type.equals("quiz") && !type.equals("truefalse") && !type.equals("poll") && !type.equals("type")) type = "quiz";
            int points = raw == null ? 1000 : raw.optInt("points", 1000);
            if (points != 0 && points != 1000 && points != 2000) points = 1000;
            JSONArray opts = new JSONArray();
            JSONArray rawOpts = raw == null ? null : raw.optJSONArray("options");
            if (rawOpts != null) for (int i = 0; i < Math.min(4, rawOpts.length()); i++) opts.put(rawOpts.isNull(i) ? "" : rawOpts.optString(i, ""));
            else { opts.put(""); opts.put(""); }
            int limit = raw == null ? 20 : raw.optInt("limit", 20);
            if (limit < 5) limit = 5; if (limit > 60) limit = 60;
            out.put("text", raw == null ? "" : raw.optString("text", "").substring(0, Math.min(200, raw.optString("text", "").length())));
            out.put("options", opts);
            if (type.equals("poll") || type.equals("type") || raw == null || raw.isNull("correct")) out.put("correct", JSONObject.NULL);
            else out.put("correct", raw.optInt("correct", 0));
            out.put("limit", limit); out.put("type", type); out.put("points", points);
            out.put("timer", raw == null || !raw.has("timer") || raw.isNull("timer") || raw.optBoolean("timer", true));
            if (raw != null && raw.has("typedAnswer") && !raw.isNull("typedAnswer")) out.put("typedAnswer", raw.optString("typedAnswer", ""));
        } catch (JSONException ignored) {}
        return out;
    }

    static int score(JSONObject q, boolean correct, double leftFrac, int streak, String mode) {
        if (!correct) return 0;
        if (q.optString("type", "quiz").equals("poll")) return 0;
        int points = q.optInt("points", 1000);
        if (points == 0) return 0;
        if ("accuracy".equals(mode)) return points;
        double left = Math.max(0, Math.min(1, leftFrac));
        return (int) Math.round(points * (0.5 + 0.5 * left)) + Math.min(Math.max(0, streak), 5) * 50;
    }

    private String validateQuestion(JSONObject q) {
        String text = q.optString("text", "");
        if (text.trim().isEmpty()) return "Every question needs text.";
        String type = q.optString("type", "quiz");
        JSONArray opts = q.optJSONArray("options");
        int nonEmpty = 0;
        if (opts != null) for (int i = 0; i < opts.length(); i++) if (!opts.optString(i, "").trim().isEmpty()) nonEmpty++;
        if (type.equals("type")) {
            if (q.optString("typedAnswer", "").trim().isEmpty()) return "Typed question needs an expected answer.";
        } else if (nonEmpty < 2) return "Fill in at least two answers for every question.";
        if ((type.equals("quiz") || type.equals("truefalse")) && !q.isNull("correct")) {
            int c = q.optInt("correct", -1);
            if (c < 0 || (opts != null && c >= opts.length())) return "Mark a correct answer for every question.";
        }
        return null;
    }

    private String validateQuiz(JSONObject body) {
        String title = body.optString("title", "");
        if (title.trim().isEmpty() || title.length() > 80) return "Give the quiz a name.";
        JSONArray qs = body.optJSONArray("questions");
        if (qs == null || qs.length() < 1 || qs.length() > 50) return "Quiz needs between 1 and 50 questions.";
        for (int i = 0; i < qs.length(); i++) {
            String e = validateQuestion(normalize(qs.optJSONObject(i)));
            if (e != null) return e;
        }
        return null;
    }

    // ---------- CSV (mirror src/quizTypes.ts) ----------
    static List<List<String>> parseCsvRows(String csv) {
        List<List<String>> rows = new ArrayList<>();
        List<String> row = new ArrayList<>();
        StringBuilder field = new StringBuilder();
        boolean quoted = false;
        for (int i = 0; i < csv.length(); i++) {
            char c = csv.charAt(i);
            if (quoted) {
                if (c == '"' && i + 1 < csv.length() && csv.charAt(i + 1) == '"') { field.append('"'); i++; }
                else if (c == '"') quoted = false;
                else field.append(c);
                continue;
            }
            if (c == '"') quoted = true;
            else if (c == ',') { row.add(field.toString()); field.setLength(0); }
            else if (c == '\n') { row.add(field.toString()); rows.add(new ArrayList<>(row)); row.clear(); field.setLength(0); }
            else if (c != '\r') field.append(c);
        }
        if (field.length() > 0 || !row.isEmpty()) { row.add(field.toString()); rows.add(row); }
        rows.removeIf(r -> r.stream().allMatch(s -> s.trim().isEmpty()));
        return rows;
    }

    static Integer resolveCorrect(String raw, List<String> options, boolean oneBased) {
        String value = raw == null ? "" : raw.trim();
        if (value.isEmpty()) return null;
        try {
            int n = Integer.parseInt(value);
            int i = oneBased ? n - 1 : n;
            return (i >= 0 && i < options.size()) ? i : 0;
        } catch (NumberFormatException ignored) {}
        for (int i = 0; i < options.size(); i++) if (options.get(i).trim().equalsIgnoreCase(value)) return i;
        return 0;
    }

    static JSONObject parseQuizCsv(String csv) {
        List<List<String>> rows = parseCsvRows(csv);
        if (rows.isEmpty()) throw new IllegalArgumentException("CSV is empty");
        List<String> head = new ArrayList<>();
        for (String h : rows.get(0)) head.add(h.trim().toLowerCase().replaceAll("\\s+", " "));
        boolean hasHeader = head.stream().anyMatch(h -> h.matches("^(question|prompt|answer\\s*\\d+|option\\s*\\d+|correct|time|seconds|points|type).*"));
        java.util.function.BiFunction<List<String>, String[], String> get = (row, needles) -> {
            for (String needle : needles) for (int i = 0; i < head.size(); i++)
                if (head.get(i).contains(needle)) return i < row.size() ? row.get(i).trim() : "";
            return "";
        };
        java.util.function.IntFunction<Integer> answerCol = n -> {
            for (int i = 0; i < head.size(); i++) {
                String compact = head.get(i).replaceAll("\\s", "");
                if (compact.startsWith("answer" + n) || compact.startsWith("option" + n)) return i;
            }
            return -1;
        };
        String title = hasHeader && rows.size() > 1 ? get.apply(rows.get(1), new String[]{"title"}) : "";
        if (title.isEmpty()) title = "Imported quiz";
        List<List<String>> data = hasHeader ? rows.subList(1, rows.size()) : rows;
        JSONArray questions = new JSONArray();
        try {
            for (List<String> row : data) {
                String typeRaw = get.apply(row, new String[]{"type"});
                String type = (typeRaw.equals("quiz") || typeRaw.equals("truefalse") || typeRaw.equals("poll") || typeRaw.equals("type")) ? typeRaw : "quiz";
                String text; List<String> options; Integer correct; int limit = 20, points = 1000;
                if (hasHeader) {
                    text = get.apply(row, new String[]{"question", "prompt"});
                    options = new ArrayList<>();
                    for (int n = 1; n <= 4; n++) { int ci = answerCol.apply(n); String v = ci >= 0 && ci < row.size() ? row.get(ci).trim() : ""; if (!v.isEmpty()) options.add(v); }
                    String correctRaw = get.apply(row, new String[]{"correct"});
                    boolean kahootStyle = head.stream().anyMatch(h -> h.contains("correct answer"));
                    correct = (type.equals("poll") || correctRaw.isEmpty()) ? null : resolveCorrect(correctRaw, options, kahootStyle);
                    String sec = get.apply(row, new String[]{"seconds", "time"});
                    if (!sec.isEmpty()) try { limit = Integer.parseInt(sec); } catch (NumberFormatException ignored) {}
                    String pts = get.apply(row, new String[]{"points"});
                    if (!pts.isEmpty()) try { points = Integer.parseInt(pts); } catch (NumberFormatException ignored) {}
                } else {
                    text = row.isEmpty() ? "" : row.get(0).trim();
                    String last = row.size() > 0 ? row.get(row.size() - 1).trim() : "";
                    String second = row.size() > 1 ? row.get(row.size() - 2).trim() : "";
                    boolean hasSeconds = false;
                    try { hasSeconds = Double.parseDouble(second) > 0; } catch (Exception ignored) {}
                    if (hasSeconds) try { limit = Integer.parseInt(second); } catch (Exception ignored) {}
                    int endExclusive = hasSeconds ? row.size() - 2 : row.size() - 1;
                    options = new ArrayList<>();
                    for (int i = 1; i < endExclusive && options.size() < 4; i++) { String v = row.get(i).trim(); if (!v.isEmpty()) options.add(v); }
                    correct = resolveCorrect(last, options, true);
                }
                if (text.isEmpty() || options.size() < 2) throw new IllegalArgumentException("Each CSV row needs a question and at least two answers");
                JSONObject raw = new JSONObject();
                raw.put("text", text);
                JSONArray a = new JSONArray(); for (String o : options) a.put(o);
                raw.put("options", a);
                if (correct == null) raw.put("correct", JSONObject.NULL); else raw.put("correct", correct);
                raw.put("limit", limit); raw.put("points", points); raw.put("type", type); raw.put("timer", true);
                String ta = get.apply(row, new String[]{"typedanswer", "typed answer"});
                if (!ta.isEmpty()) raw.put("typedAnswer", ta);
                questions.put(normalize(raw));
            }
            if (questions.length() == 0) throw new IllegalArgumentException("CSV has no questions");
            JSONObject out = new JSONObject(); out.put("title", title); out.put("questions", questions);
            return out;
        } catch (JSONException e) { throw new IllegalArgumentException(e.getMessage()); }
    }

    static String serializeQuizCsv(String title, JSONArray questions) {
        StringBuilder sb = new StringBuilder("question,option1,option2,option3,option4,correct,seconds,points,type,typedAnswer\n");
        for (int i = 0; i < questions.length(); i++) {
            JSONObject q = questions.optJSONObject(i);
            if (q == null) continue;
            JSONArray opts = q.optJSONArray("options");
            sb.append(cell(q.optString("text", "")));
            for (int n = 0; n < 4; n++) sb.append(',').append(cell(opts != null && n < opts.length() ? opts.optString(n, "") : ""));
            sb.append(',').append(q.isNull("correct") ? "" : cell(String.valueOf(q.optInt("correct", 0))));
            sb.append(',').append(q.optInt("limit", 20));
            sb.append(',').append(q.optInt("points", 1000));
            sb.append(',').append(cell(q.optString("type", "quiz")));
            sb.append(',').append(cell(q.isNull("typedAnswer") ? "" : q.optString("typedAnswer", "")));
            sb.append('\n');
        }
        return sb.toString();
    }

    private static String cell(String v) {
        if (v == null) return "";
        return (v.contains(",") || v.contains("\"") || v.contains("\n") || v.contains("\r")) ? "\"" + v.replace("\"", "\"\"") + "\"" : v;
    }

    // ---------- game engine ----------
    private String randomPin() {
        String pin;
        do { pin = String.format("%06d", random.nextInt(1000000)); } while (games.containsKey(pin));
        return pin;
    }
    private String randomToken() {
        String chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 16; i++) sb.append(chars.charAt(random.nextInt(chars.length())));
        return sb.toString();
    }

    private JSONObject view(Game g) {
        JSONObject b = new JSONObject();
        try {
            boolean showQ = g.phase == phaseHolder.QUESTION || g.phase == phaseHolder.REVEAL;
            JSONObject cur = showQ && g.qi >= 0 && g.qi < g.qs.length() ? g.qs.optJSONObject(g.qi) : null;
            b.put("pin", g.pin); b.put("phase", g.phase.name().toLowerCase()); b.put("now", System.currentTimeMillis());
            b.put("title", g.title); b.put("mode", g.mode);
            b.put("questionType", cur == null ? "quiz" : cur.optString("type", "quiz"));
            b.put("pointsAllowed", cur == null ? 1000 : cur.optInt("points", 1000));
            JSONArray players = new JSONArray();
            List<Player> sorted = new ArrayList<>(g.players.values());
            sorted.sort((x, y) -> Integer.compare(y.score, x.score));
            int answered = 0;
            for (Player p : sorted) {
                JSONObject po = new JSONObject(); po.put("name", p.name); po.put("avatar", p.avatar); po.put("score", p.score); po.put("online", p.online);
                players.put(po); if (p.hasAnswer) answered++;
            }
            b.put("players", players); b.put("answered", answered);
            if (showQ && cur != null) {
                JSONObject qo = new JSONObject();
                qo.put("index", g.qi); qo.put("total", g.qs.length()); qo.put("text", cur.optString("text", ""));
                qo.put("options", cur.optJSONArray("options")); qo.put("limit", cur.optInt("limit", 20));
                qo.put("endsAt", g.endsAt); qo.put("timed", cur.optBoolean("timer", true));
                b.put("q", qo);
            } else b.put("q", JSONObject.NULL);
            if (g.phase == phaseHolder.REVEAL && cur != null) {
                JSONObject ro = new JSONObject();
                if (cur.isNull("correct")) ro.put("correct", JSONObject.NULL); else ro.put("correct", cur.optInt("correct", 0));
                JSONArray counts = new JSONArray();
                JSONArray opts = cur.optJSONArray("options");
                int n = opts == null ? 0 : opts.length();
                for (int i = 0; i < n; i++) { int c = 0; for (Player p : g.players.values()) if (p.hasAnswer && p.choice == i) c++; counts.put(c); }
                ro.put("counts", counts); b.put("reveal", ro);
            } else b.put("reveal", JSONObject.NULL);
        } catch (JSONException ignored) {}
        return b;
    }

    private JSONObject viewFor(Game g, String role, Player p) {
        JSONObject b = view(g);
        try {
            b.put("role", role);
            if ("player".equals(role) && p != null) {
                JSONArray sorted = b.optJSONArray("players");
                int rank = 0;
                if (sorted != null) for (int i = 0; i < sorted.length(); i++) if (sorted.optJSONObject(i).optString("name").equals(p.name)) { rank = i + 1; break; }
                JSONObject me = new JSONObject();
                me.put("name", p.name); me.put("avatar", p.avatar); me.put("score", p.score); me.put("rank", rank);
                if (p.hasAnswer) me.put("answered", p.choice); else me.put("answered", JSONObject.NULL);
                if (p.correctFlag == null) me.put("correct", JSONObject.NULL); else me.put("correct", p.correctFlag);
                me.put("gained", p.gained); me.put("streak", p.streak);
                b.put("me", me);
            }
        } catch (JSONException ignored) {}
        return b;
    }

    private void reveal(Game g) {
        synchronized (lock) {
            if (g.phase != phaseHolder.QUESTION) return;
            g.phase = phaseHolder.REVEAL;
            JSONObject cur = g.qs.optJSONObject(g.qi);
            JSONArray answers = arr("answers");
            for (Player p : g.players.values()) {
                p.correctFlag = p.hasAnswer && p.correct;
                p.gained = p.hasAnswer ? p.storedPts : 0;
                p.streak = p.correctFlag ? p.streak + 1 : 0;
                p.score += p.gained;
                try {
                    JSONObject row = new JSONObject();
                    row.put("id", nextId("nextAnswerId")); row.put("pin", g.pin); row.put("question_index", g.qi);
                    row.put("question", cur == null ? "" : cur.optString("text", ""));
                    row.put("name", p.name);
                    if (p.hasAnswer) row.put("choice", p.choice); else row.put("choice", JSONObject.NULL);
                    if (p.typed == null) row.put("typed", JSONObject.NULL); else row.put("typed", p.typed);
                    row.put("correct", p.correctFlag ? 1 : 0); row.put("points", p.gained);
                    answers.put(row);
                } catch (JSONException ignored) {}
            }
            save();
        }
    }

    private void next(Game g) {
        synchronized (lock) {
            if (g.phase != phaseHolder.LOBBY && g.phase != phaseHolder.REVEAL) return;
            g.qi++;
            if (g.qi >= g.qs.length()) {
                g.phase = phaseHolder.FINAL;
                JSONArray results = arr("results");
                JSONObject quiz = findQuiz(g.quizId);
                for (Player p : g.players.values()) {
                    try {
                        JSONObject row = new JSONObject();
                        row.put("id", nextId("nextResultId")); row.put("pin", g.pin); row.put("quiz_id", g.quizId);
                        row.put("title", quiz == null ? g.title : quiz.optString("title", g.title));
                        row.put("professor", quiz == null ? "" : quiz.optString("professor", ""));
                        row.put("name", p.name); row.put("score", p.score); row.put("created_at", Instant.now().toString());
                        results.put(row);
                    } catch (JSONException ignored) {}
                }
                save(); return;
            }
            for (Player p : g.players.values()) { p.hasAnswer = false; p.choice = -1; p.typed = null; p.correct = false; p.correctFlag = null; p.gained = 0; }
            g.phase = phaseHolder.QUESTION;
            JSONObject cur = normalize(g.qs.optJSONObject(g.qi));
            boolean timer = cur.optBoolean("timer", true);
            int limit = cur.optInt("limit", 20);
            g.endsAt = timer ? System.currentTimeMillis() + limit * 1000L : 0;
            if (timer) scheduler.schedule(() -> reveal(g), limit * 1000L + 100, TimeUnit.MILLISECONDS);
        }
    }

    private JSONObject findQuiz(int id) {
        JSONArray quizzes = arr("quizzes");
        for (int i = 0; i < quizzes.length(); i++) { JSONObject q = quizzes.optJSONObject(i); if (q != null && q.optInt("id") == id) return q; }
        return null;
    }

    private JSONObject ackError(String message) {
        JSONObject o = new JSONObject();
        try { o.put("error", message); } catch (JSONException ignored) {}
        return o;
    }

    private JSONObject doCreate(int quizId) {
        JSONObject quiz = findQuiz(quizId);
        if (quiz == null) return ackError("Quiz not found");
        try {
            Game g = new Game();
            g.pin = randomPin(); g.quizId = quizId; g.title = quiz.optString("title", "");
            g.mode = quiz.optString("mode", "speed"); g.hostToken = randomToken();
            JSONArray rawQs = quiz.optJSONArray("questions");
            JSONArray qs = new JSONArray();
            if (rawQs != null) for (int i = 0; i < rawQs.length(); i++) qs.put(normalize(rawQs.optJSONObject(i)));
            g.qs = qs; games.put(g.pin, g);
            JSONObject ack = new JSONObject(); ack.put("pin", g.pin); ack.put("token", g.hostToken);
            return ack;
        } catch (JSONException e) { return ackError("Quiz not found"); }
    }

    private JSONObject doJoin(String pin, String name, int avatar) {
        Game g = games.get(pin);
        if (g == null) return ackError("No game with that PIN.");
        if (g.phase != phaseHolder.LOBBY) return ackError("That game has already started.");
        for (Player p : g.players.values()) if (p.name.equalsIgnoreCase(name)) return ackError("That name is taken. Pick another.");
        Player p = new Player();
        p.token = randomToken(); p.name = name; p.avatar = avatar; p.online = true;
        g.players.put(p.token, p);
        JSONObject ack = new JSONObject();
        try { ack.put("pin", g.pin); ack.put("token", p.token); } catch (JSONException ignored) {}
        return ack;
    }

    private JSONObject doResume(String role, String pin, String token) {
        Game g = games.get(pin);
        if (g == null) return ackError("gone");
        if ("host".equals(role)) { if (!g.hostToken.equals(token)) return ackError("gone"); }
        else { Player p = g.players.get(token); if (p == null) return ackError("gone"); p.online = true; }
        JSONObject ack = new JSONObject();
        try { ack.put("ok", true); } catch (JSONException ignored) {}
        return ack;
    }

    private void doAnswer(Game g, Player p, Integer choice, String typed) {
        synchronized (lock) {
            if (g.phase != phaseHolder.QUESTION || p.hasAnswer) return;
            if (g.endsAt != 0 && System.currentTimeMillis() > g.endsAt + 300) return;
            JSONObject cur = normalize(g.qs.optJSONObject(g.qi));
            JSONArray opts = cur.optJSONArray("options");
            if (choice != null && opts != null && choice >= opts.length()) return;
            String type = cur.optString("type", "quiz");
            if (type.equals("type") && (typed == null || typed.trim().isEmpty())) return;
            if (!type.equals("type") && !type.equals("poll") && choice == null) return;
            double left = g.endsAt == 0 ? 1.0 : Math.max(0, g.endsAt - System.currentTimeMillis()) / (cur.optInt("limit", 20) * 1000.0);
            boolean correct;
            if (type.equals("poll")) correct = false;
            else if (type.equals("type")) correct = typed != null && typed.trim().equalsIgnoreCase(cur.optString("typedAnswer", "").trim());
            else correct = choice != null && !cur.isNull("correct") && choice == cur.optInt("correct", -1);
            int pts = score(cur, correct, left, p.streak, g.mode);
            p.hasAnswer = true; p.choice = choice == null ? -1 : choice; p.typed = typed; p.correct = correct;
            p.storedPts = pts;
            boolean all = true;
            for (Player x : g.players.values()) if (!x.hasAnswer) { all = false; break; }
            if (all) reveal(g);
        }
    }

    // ---------- HTTP ----------
    private Response resp(int status, String mime, String body) {
        Response r = newFixedLengthResponse(status == 204 ? Response.Status.NO_CONTENT : statusCode(status), mime, body == null ? "" : body);
        addCors(r);
        return r;
    }
    private void addCors(Response r) {
        r.addHeader("Access-Control-Allow-Origin", "*");
        r.addHeader("Access-Control-Allow-Headers", "Content-Type");
        r.addHeader("Access-Control-Allow-Methods", "GET,POST,PUT,DELETE,OPTIONS");
    }
    private Response serveStatic(String uri) {
        if (assets == null) return null;
        String rel = "/".equals(uri) ? "index.html" : uri.substring(1);
        if (rel.contains("..")) return null;
        byte[] data = assets.read(rel);
        if (data == null && !rel.contains(".")) data = assets.read("index.html");
        if (data == null) return null;
        String mime = (rel.endsWith(".html") || !rel.contains(".")) ? "text/html"
            : rel.endsWith(".js") ? "application/javascript"
            : rel.endsWith(".css") ? "text/css"
            : rel.endsWith(".json") || rel.endsWith(".map") ? "application/json"
            : rel.endsWith(".png") ? "image/png"
            : rel.endsWith(".svg") ? "image/svg+xml" : "application/octet-stream";
        Response r = newFixedLengthResponse(Response.Status.OK, mime, new ByteArrayInputStream(data), data.length);
        addCors(r);
        return r;
    }
    private Response.Status statusCode(int code) {
        switch (code) {
            case 200: return Response.Status.OK;
            case 400: return Response.Status.BAD_REQUEST;
            case 404: return Response.Status.NOT_FOUND;
            case 500: return Response.Status.INTERNAL_ERROR;
            default: return Response.Status.OK;
        }
    }
    private Response json(int status, JSONObject body) { return resp(status, "application/json", body == null ? "{}" : body.toString()); }
    private Response json(int status, JSONArray body) { return resp(status, "application/json", body == null ? "[]" : body.toString()); }
    private Response err(int status, String message) {
        JSONObject o = new JSONObject();
        try { o.put("error", message); } catch (JSONException ignored) {}
        return json(status, o);
    }

    private String readBody(IHTTPSession session) {
        try {
            InputStream in = session.getInputStream();
            if (in == null) return "";
            // Read exactly Content-Length bytes: keep-alive connections never EOF.
            long len = 0;
            try { len = Long.parseLong(session.getHeaders().getOrDefault("content-length", "0")); } catch (Exception ignored) {}
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            long remaining = len;
            while (remaining > 0) {
                int n = in.read(buf, 0, (int) Math.min(buf.length, remaining));
                if (n < 0) break;
                out.write(buf, 0, n);
                remaining -= n;
            }
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (Exception e) { return ""; }
    }

    public static List<String> lanAddresses() {
        List<String> out = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> ifs = NetworkInterface.getNetworkInterfaces();
            while (ifs.hasMoreElements()) {
                NetworkInterface ni = ifs.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                Enumeration<InetAddress> addrs = ni.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress a = addrs.nextElement();
                    if (a instanceof Inet4Address && !a.isLoopbackAddress()) out.add(a.getHostAddress());
                }
            }
        } catch (Exception ignored) {}
        out.sort((a, b) -> Integer.compare(rank(a), rank(b)));
        return out;
    }
    private static int rank(String ip) {
        if (ip.startsWith("192.168.")) return 0;
        if (ip.startsWith("10.")) return 1;
        if (ip.startsWith("172.")) return 2;
        return 3;
    }
    public static String firstLanIp() {
        List<String> ips = lanAddresses();
        return ips.isEmpty() ? "127.0.0.1" : ips.get(0);
    }

    private int parsePathId(String uri, String prefix) {
        try { return Integer.parseInt(uri.substring(prefix.length())); } catch (Exception e) { return -1; }
    }

    @Override
    public Response serve(IHTTPSession session) {
        try {
            String method = session.getMethod().name();
            String uri = session.getUri();
            if ("OPTIONS".equals(method)) return resp(204, "text/plain", "");
            if ("GET".equals(method) && !uri.startsWith("/api/")) {
                Response stat = serveStatic(uri);
                if (stat != null) return stat;
            }
            String bodyText = ("POST".equals(method) || "PUT".equals(method)) ? readBody(session) : "";
            JSONObject body = new JSONObject();
            if (!bodyText.trim().isEmpty()) { try { body = new JSONObject(bodyText); } catch (JSONException ignored) {} }
            Map<String, String> params = session.getParms();

            synchronized (lock) {
                if ("/api/info".equals(uri) && "GET".equals(method)) {
                    JSONObject o = new JSONObject();
                    o.put("running", true); o.put("port", getListeningPort());
                    JSONArray a = new JSONArray(); for (String ip : lanAddresses()) a.put(ip);
                    o.put("addresses", a);
                    return json(200, o);
                }
                if ("/api/quizzes".equals(uri) && "GET".equals(method)) {
                    JSONArray quizzes = arr("quizzes");
                    JSONArray out = new JSONArray();
                    for (int i = quizzes.length() - 1; i >= 0; i--) {
                        JSONObject q = quizzes.optJSONObject(i);
                        if (q == null) continue;
                        JSONObject s = new JSONObject();
                        s.put("id", q.optInt("id")); s.put("title", q.optString("title", ""));
                        s.put("mode", q.optString("mode", "speed")); s.put("professor", q.optString("professor", ""));
                        JSONArray qs = q.optJSONArray("questions"); s.put("count", qs == null ? 0 : qs.length());
                        out.put(s);
                    }
                    return json(200, out);
                }
                if ("/api/quizzes/import".equals(uri) && "POST".equals(method)) {
                    try {
                        JSONObject parsed = parseQuizCsv(body.optString("csv", ""));
                        JSONArray qs = parsed.optJSONArray("questions");
                        for (int i = 0; i < qs.length(); i++) { String e = validateQuestion(qs.optJSONObject(i)); if (e != null) return err(400, e); }
                        JSONObject quiz = new JSONObject();
                        quiz.put("title", parsed.optString("title", "Imported quiz")); quiz.put("mode", "speed"); quiz.put("professor", ""); quiz.put("questions", qs);
                        JSONObject wrap = new JSONObject(); wrap.put("quiz", quiz);
                        return json(200, wrap);
                    } catch (IllegalArgumentException e) { return err(400, e.getMessage()); }
                }
                if (uri.startsWith("/api/quizzes/") && uri.endsWith("/export.csv") && "GET".equals(method)) {
                    int id = parsePathId(uri.substring(0, uri.length() - "/export.csv".length()), "/api/quizzes/");
                    JSONObject q = findQuiz(id);
                    if (q == null) return err(404, "Quiz not found");
                    Response r = resp(200, "text/csv; charset=utf-8", serializeQuizCsv(q.optString("title", ""), q.optJSONArray("questions")));
                    r.addHeader("Content-Disposition", "attachment; filename=\"quiz.csv\"");
                    return r;
                }
                if (uri.startsWith("/api/quizzes/")) {
                    int id = parsePathId(uri, "/api/quizzes/");
                    JSONObject existing = findQuiz(id);
                    if ("GET".equals(method)) {
                        if (existing == null) return err(404, "Quiz not found");
                        return json(200, existing);
                    }
                    if ("PUT".equals(method)) {
                        if (existing == null) return err(404, "Quiz not found");
                        String e = validateQuiz(body); if (e != null) return err(400, e);
                        existing.put("title", body.optString("title", "").trim());
                        existing.put("mode", body.optString("mode", "speed"));
                        existing.put("professor", body.optString("professor", ""));
                        JSONArray nq = new JSONArray(); JSONArray bq = body.optJSONArray("questions");
                        if (bq != null) for (int i = 0; i < bq.length(); i++) nq.put(normalize(bq.optJSONObject(i)));
                        existing.put("questions", nq); save();
                        JSONObject ok = new JSONObject(); ok.put("ok", true); return json(200, ok);
                    }
                    if ("DELETE".equals(method)) {
                        JSONArray quizzes = arr("quizzes");
                        for (int i = quizzes.length() - 1; i >= 0; i--) if (quizzes.optJSONObject(i).optInt("id") == id) { quizzes.remove(i); save(); JSONObject ok = new JSONObject(); ok.put("ok", true); return json(200, ok); }
                        return err(404, "Quiz not found");
                    }
                }
                if ("/api/quizzes".equals(uri) && "POST".equals(method)) {
                    String e = validateQuiz(body); if (e != null) return err(400, e);
                    JSONObject quiz = new JSONObject();
                    quiz.put("id", nextId("nextQuizId")); quiz.put("title", body.optString("title", "").trim());
                    quiz.put("mode", body.optString("mode", "speed")); quiz.put("professor", body.optString("professor", ""));
                    JSONArray nq = new JSONArray(); JSONArray bq = body.optJSONArray("questions");
                    if (bq != null) for (int i = 0; i < bq.length(); i++) nq.put(normalize(bq.optJSONObject(i)));
                    quiz.put("questions", nq);
                    arr("quizzes").put(quiz); save();
                    JSONObject ok = new JSONObject(); ok.put("id", quiz.optInt("id"));
                    return json(200, ok);
                }
                if ("/api/question-bank".equals(uri) && "GET".equals(method)) {
                    JSONArray bank = arr("bank"); JSONArray out = new JSONArray();
                    for (int i = bank.length() - 1; i >= 0; i--) { JSONObject b = bank.optJSONObject(i); if (b != null) out.put(b); }
                    return json(200, out);
                }
                if ("/api/question-bank".equals(uri) && "POST".equals(method)) {
                    JSONObject q = normalize(body.optJSONObject("question"));
                    String e = validateQuestion(q);
                    if (e != null) return err(400, e);
                    JSONObject entry = new JSONObject();
                    entry.put("id", nextId("nextBankId")); entry.put("professor", body.optString("professor", "")); entry.put("question", q);
                    arr("bank").put(entry); save();
                    JSONObject ok = new JSONObject(); ok.put("id", entry.optInt("id"));
                    return json(200, ok);
                }
                if (uri.startsWith("/api/question-bank/") && "DELETE".equals(method)) {
                    int id = parsePathId(uri, "/api/question-bank/");
                    JSONArray bank = arr("bank");
                    for (int i = bank.length() - 1; i >= 0; i--) if (bank.optJSONObject(i).optInt("id") == id) { bank.remove(i); save(); JSONObject ok = new JSONObject(); ok.put("ok", true); return json(200, ok); }
                    return err(404, "Question not found");
                }
                if ("/api/results".equals(uri) && "GET".equals(method)) {
                    JSONArray results = arr("results"); JSONArray out = new JSONArray();
                    for (int i = results.length() - 1; i >= 0 && out.length() < 500; i--) out.put(results.opt(i));
                    return json(200, out);
                }
                if (uri.startsWith("/api/reports/") && "GET".equals(method)) {
                    String pin = uri.substring("/api/reports/".length());
                    JSONObject meta = null;
                    JSONArray results = arr("results");
                    for (int i = results.length() - 1; i >= 0; i--) { JSONObject r = results.optJSONObject(i); if (r != null && pin.equals(r.optString("pin"))) { meta = r; break; } }
                    JSONArray answers = arr("answers"); JSONArray rows = new JSONArray();
                    for (int i = 0; i < answers.length(); i++) {
                        JSONObject a = answers.optJSONObject(i);
                        if (a == null || !pin.equals(a.optString("pin"))) continue;
                        JSONObject row = new JSONObject();
                        row.put("id", a.optInt("id")); row.put("pin", pin); row.put("question_index", a.optInt("question_index"));
                        row.put("name", a.optString("name", ""));
                        if (a.isNull("choice")) row.put("choice", JSONObject.NULL); else row.put("choice", a.optInt("choice"));
                        if (a.isNull("typed")) row.put("typed", JSONObject.NULL); else row.put("typed", a.optString("typed", ""));
                        row.put("correct", a.optInt("correct", 0) != 0); row.put("points", a.optInt("points", 0));
                        rows.put(row);
                    }
                    JSONObject out = new JSONObject();
                    out.put("pin", pin); out.put("title", meta == null ? "" : meta.optString("title", "")); out.put("professor", meta == null ? "" : meta.optString("professor", "")); out.put("rows", rows);
                    return json(200, out);
                }
                if ("/api/reports.csv".equals(uri) && "GET".equals(method)) {
                    String pin = params.getOrDefault("pin", "");
                    StringBuilder sb = new StringBuilder("pin,question,player,choice,typed,correct,points\n");
                    JSONArray answers = arr("answers");
                    for (int i = 0; i < answers.length(); i++) {
                        JSONObject a = answers.optJSONObject(i);
                        if (a == null || !pin.equals(a.optString("pin"))) continue;
                        sb.append(cell(pin)).append(',').append(cell(a.optString("question", ""))).append(',').append(cell(a.optString("name", ""))).append(',')
                          .append(a.isNull("choice") ? "" : String.valueOf(a.optInt("choice"))).append(',')
                          .append(cell(a.isNull("typed") ? "" : a.optString("typed", ""))).append(',')
                          .append(a.optInt("correct", 0) != 0 ? "yes" : "no").append(',').append(a.optInt("points", 0)).append('\n');
                    }
                    Response r = resp(200, "text/csv; charset=utf-8", sb.toString());
                    r.addHeader("Content-Disposition", "attachment; filename=\"report-" + pin + ".csv\"");
                    return r;
                }
                if ("/api/poll".equals(uri) && "GET".equals(method)) {
                    String role = params.getOrDefault("role", ""), pin = params.getOrDefault("pin", ""), token = params.getOrDefault("token", "");
                    Game g = games.get(pin);
                    if (g == null) return err(404, "gone");
                    if ("host".equals(role)) {
                        if (!g.hostToken.equals(token)) return err(404, "gone");
                        return json(200, viewFor(g, "host", null));
                    }
                    Player p = g.players.get(token);
                    if (p == null) return err(404, "gone");
                    p.online = true;
                    return json(200, viewFor(g, "player", p));
                }
                if ("/api/action".equals(uri) && "POST".equals(method)) {
                    JSONObject payload = body.optJSONObject("payload");
                    if (payload == null) payload = new JSONObject();
                    String event = body.optString("event", "");
                    String token = body.optString("token", "");
                    if ("host:create".equals(event)) return json(200, doCreate(payload.optInt("quizId", -1)));
                    if ("player:join".equals(event)) {
                        String pin = payload.optString("pin", ""), name = payload.optString("name", "").trim();
                        int avatar = payload.optInt("avatar", 0);
                        if (pin.length() != 6 || name.isEmpty() || name.length() > 20 || avatar < 0 || avatar > 19)
                            return json(200, ackError("Enter a 6-digit PIN, a name up to 20 characters, and an avatar from 0 to 19."));
                        return json(200, doJoin(pin, name, avatar));
                    }
                    if ("resume".equals(event)) return json(200, doResume(payload.optString("role", ""), payload.optString("pin", ""), payload.optString("token", "")));
                    if ("host:next".equals(event) || "host:skip".equals(event)) {
                        for (Game g : games.values()) if (g.hostToken.equals(token)) { if ("host:next".equals(event)) next(g); else reveal(g); break; }
                        JSONObject ok = new JSONObject(); ok.put("ok", true); return json(200, ok);
                    }
                    if ("player:answer".equals(event)) {
                        Integer choice = payload.isNull("choice") ? null : (payload.has("choice") ? payload.optInt("choice") : null);
                        String typed = payload.isNull("typed") ? null : payload.optString("typed", null);
                        for (Game g : games.values()) { Player p = g.players.get(token); if (p != null) { doAnswer(g, p, choice, typed); break; } }
                        JSONObject ok = new JSONObject(); ok.put("ok", true); return json(200, ok);
                    }
                    return err(400, "Unknown event");
                }
                return err(404, "Not found");
            }
        } catch (Exception e) {
            return err(500, e.getMessage() == null ? "Internal error" : e.getMessage());
        }
    }

    @Override
    public void stop() {
        scheduler.shutdownNow();
        super.stop();
    }
}
