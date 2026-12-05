interface DetectedBarcode { rawValue: string }
interface BarcodeDetector { detect(source: CanvasImageSource): Promise<DetectedBarcode[]> }
interface BarcodeDetectorCtor { new (options?: { formats?: string[] }): BarcodeDetector }
interface Window { BarcodeDetector?: BarcodeDetectorCtor }
