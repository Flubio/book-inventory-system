/** Camera barcode reading for phones. Loaded on demand because ZXing is large. */
import { BrowserMultiFormatReader, type IScannerControls } from '@zxing/browser';
import { BarcodeFormat, DecodeHintType } from '@zxing/library';
import { useEffect, useRef, useState } from 'react';

export default function CameraScanner({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const handler = useRef(onCode);
  handler.current = onCode;
  const [error, setError] = useState('');

  useEffect(() => {
    if (!navigator.mediaDevices) {
      setError('The camera needs HTTPS (or localhost). See the deployment docs.');
      return;
    }
    let controls: IScannerControls | undefined;
    let stopped = false;
    let last = { code: '', at: 0 };
    const reader = new BrowserMultiFormatReader(
      new Map([[DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13]]]),
    );
    reader
      .decodeFromConstraints(
        { video: { facingMode: 'environment' } },
        video.current as HTMLVideoElement,
        (result) => {
          if (!result) return;
          const code = result.getText();
          const now = Date.now();
          // A barcode held in view decodes many times a second; count it once until it leaves.
          const repeat = code === last.code && now - last.at < 2500;
          last = { code, at: now };
          if (!repeat) handler.current(code);
        },
      )
      .then((started) => {
        if (stopped) started.stop();
        else controls = started;
      })
      .catch((cause: Error) => setError(`Camera unavailable: ${cause.message}`));
    return () => {
      stopped = true;
      controls?.stop();
    };
  }, []);

  if (error) return <p className="error">{error}</p>;
  return <video ref={video} className="camera" muted playsInline />;
}
