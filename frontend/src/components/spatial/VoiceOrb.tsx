import { useEffect, useRef } from "react";
import css from "./process.module.css";

export default function VoiceOrb({
  stream,
  playing,
  large,
}: {
  stream: MediaStream | null;
  playing: boolean;
  large: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!,
      g = canvas.getContext("2d");
    if (!g) return;
    let ctx: AudioContext | undefined, analyser: AnalyserNode | undefined;
    const data = new Uint8Array(256);
    if (stream?.active && window.AudioContext) {
      try {
        ctx = new AudioContext();
        analyser = ctx.createAnalyser();
        analyser.fftSize = 512;
        ctx.createMediaStreamSource(stream).connect(analyser);
        void ctx.resume().catch(() => {});
      } catch {
        analyser = undefined;
      }
    }
    const quiet = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const gradient = g.createRadialGradient(160, 160, 0, 160, 160, 152);
    gradient.addColorStop(0, "#05323e");
    gradient.addColorStop(0.72, "#086970");
    gradient.addColorStop(0.8, "#33d6c3");
    gradient.addColorStop(1, "#12dcc300");
    let frame = 0,
      last = -100;
    const draw = (now: number) => {
      if (!quiet) frame = requestAnimationFrame(draw);
      if (document.hidden || now - last < (large ? 33 : 90)) return;
      last = now;
      analyser?.getByteFrequencyData(data);
      const strength = analyser
        ? Math.min(1, data.reduce((s, n) => s + n, 0) / 9000)
        : playing
          ? 0.5 + 0.3 * Math.sin(now * 0.014)
          : 0.08;
      const t = now * 0.001;
      g.clearRect(0, 0, 320, 320);
      g.fillStyle = gradient;
      g.fillRect(0, 0, 320, 320);
      for (let i = 0; i < 1200; i++) {
        const y = i / 600 - 1,
          a = i * 2.4 + t * 0.48,
          r =
            Math.sqrt(1 - y * y) *
            (119 + strength * 14 * Math.sin(t * 7 + y * 8));
        g.fillStyle = Math.cos(a) > 0 ? "#9ffffb" : "#48f8e780";
        g.fillRect(160 + r * Math.sin(a), 160 + y * 120, 2, 2);
      }
      for (let n = 0; n < 9; n++) {
        g.beginPath();
        g.strokeStyle = n === 0 ? "#ffffff" : "#67fff1ae";
        g.lineWidth = n === 0 ? 3 : 1;
        for (let x = 0; x <= 320; x += 2)
          g.lineTo(
            x,
            160 +
              Math.sin(x * 0.05 - t * 4 + n * 0.22) *
                (10 + strength * 54) *
                Math.sin((x * Math.PI) / 320) +
              n -
              4,
          );
        g.stroke();
      }
    };
    draw(0);
    return () => {
      cancelAnimationFrame(frame);
      void ctx?.close();
    };
  }, [stream, playing, large]);
  return (
    <canvas
      className={css.orb}
      ref={ref}
      width={320}
      height={320}
      style={{ width: large ? 165 : 44 }}
      aria-hidden
    />
  );
}
