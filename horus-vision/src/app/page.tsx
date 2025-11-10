'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type Scene = {
  title: string;
  description: string;
  duration: number;
};

type PlaybackStatus = "idle" | "preview" | "recording" | "rendered";

type RecorderBundle = {
  ctx: AudioContext;
  stream: MediaStream;
  stop: () => Promise<void>;
};

const SCENES: Scene[] = [
  {
    title: "Awakening the Horizon",
    description:
      "Horus welcomes the dawn over the Nile as ancient rhythms begin to rise.",
    duration: 5,
  },
  {
    title: "Pulse of Heritage",
    description:
      "Hieroglyphic beats and falcon wings ripple to life in golden light.",
    duration: 5,
  },
  {
    title: "Modern Resonance",
    description:
      "Cairo's skyline fuses with luminous sound waves and digital motifs.",
    duration: 5,
  },
  {
    title: "Crafting the Sound",
    description:
      "Producers sculpt tones in a hybrid studio of analog warmth and future tech.",
    duration: 5,
  },
  {
    title: "Horus Music Signature",
    description:
      "The emblem coalesces with the chorus, inviting artists into the light.",
    duration: 4,
  },
];

const CANVAS_WIDTH = 960;
const CANVAS_HEIGHT = 540;
const TOTAL_DURATION = SCENES.reduce(
  (sum, scene) => sum + scene.duration,
  0
);

type GlyphPoint = { x: number; y: number; phase: number };
type Building = {
  x: number;
  width: number;
  height: number;
  layerOpacity: number;
  sway: number;
};

const GLYPH_POINTS: GlyphPoint[] = (() => {
  const columns = 6;
  const rows = 8;
  const points: GlyphPoint[] = [];
  for (let col = 0; col < columns; col += 1) {
    for (let row = 0; row < rows; row += 1) {
      points.push({
        x: (col + 0.5) * (CANVAS_WIDTH / columns),
        y: (row + 0.5) * (CANVAS_HEIGHT / rows),
        phase: (col * 0.6 + row * 0.4) * Math.PI,
      });
    }
  }
  return points;
})();

const CITY_BUILDINGS: Building[] = (() => {
  const count = 18;
  const buildings: Building[] = [];
  for (let i = 0; i < count; i += 1) {
    const factor = i / count;
    const width = 50 + ((i * 47) % 70);
    const height = 140 + ((i * 61) % 160);
    buildings.push({
      x: 40 + factor * (CANVAS_WIDTH - 80),
      width,
      height,
      layerOpacity: 0.35 + ((i % 5) * 0.11),
      sway: 8 + (i % 4) * 3,
    });
  }
  return buildings;
})();

export default function Home() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | undefined>(undefined);
  const startTimeRef = useRef<number | undefined>(undefined);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const soundtrackRef = useRef<RecorderBundle | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  const [elapsed, setElapsed] = useState(0);
  const [status, setStatus] = useState<PlaybackStatus>("idle");
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { currentSceneIndex } = useMemo(() => {
    let accumulator = 0;
    for (let i = 0; i < SCENES.length; i += 1) {
      const scene = SCENES[i];
      const next = accumulator + scene.duration;
      if (elapsed < next || i === SCENES.length - 1) {
        return { currentSceneIndex: i };
      }
      accumulator = next;
    }
    return { currentSceneIndex: 0 };
  }, [elapsed]);

  const cancelAnimation = useCallback(() => {
    if (animationFrameRef.current !== undefined) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = undefined;
    }
  }, []);

  const resetCanvasSize = useCallback((canvas: HTMLCanvasElement) => {
    const ratio = window.devicePixelRatio || 1;
    canvas.width = CANVAS_WIDTH * ratio;
    canvas.height = CANVAS_HEIGHT * ratio;
    canvas.style.width = `${CANVAS_WIDTH}px`;
    canvas.style.height = `${CANVAS_HEIGHT}px`;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Unable to initialise canvas context.");
    }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return ctx;
  }, []);

  const drawFrame = useCallback((ctx: CanvasRenderingContext2D, time: number) => {
    ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

    const { index, progress } = getSceneInfo(time);
    if (index === 0) {
      drawDawnScene(ctx, progress);
    } else if (index === 1) {
      drawFalconScene(ctx, progress);
    } else if (index === 2) {
      drawMetropolisScene(ctx, progress);
    } else if (index === 3) {
      drawStudioScene(ctx, progress);
    } else {
      drawFinaleScene(ctx, progress);
    }

    drawOverlay(ctx, time / TOTAL_DURATION);
  }, []);

  const finishPlayback = useCallback(() => {
    cancelAnimation();
    startTimeRef.current = undefined;
    if (status === "recording") {
      recorderRef.current?.stop();
    } else {
      setStatus("idle");
    }
  }, [cancelAnimation, status]);

  const handleAnimationStep = useCallback(
    (timestamp: number) => {
      if (!canvasRef.current) return;
      if (startTimeRef.current === undefined) {
        startTimeRef.current = timestamp;
      }

      const elapsedSeconds = (timestamp - startTimeRef.current) / 1000;
      const capped = Math.min(elapsedSeconds, TOTAL_DURATION);
      setElapsed(capped);

      const ctx = canvasRef.current.getContext("2d");
      if (ctx) {
        drawFrame(ctx, capped);
      }

      if (elapsedSeconds >= TOTAL_DURATION) {
        finishPlayback();
        return;
      }

      animationFrameRef.current = requestAnimationFrame(handleAnimationStep);
    },
    [drawFrame, finishPlayback]
  );

  const createSoundtrack = useCallback(async (): Promise<RecorderBundle> => {
    const audioCtx = new AudioContext();
    await audioCtx.resume();

    const destination = audioCtx.createMediaStreamDestination();
    const masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.22;
    masterGain.connect(destination);
    masterGain.connect(audioCtx.destination);

    const schedulePad = () => {
      const pad = audioCtx.createOscillator();
      const padGain = audioCtx.createGain();
      pad.type = "sawtooth";
      pad.frequency.setValueAtTime(220, audioCtx.currentTime);
      padGain.gain.setValueAtTime(0.001, audioCtx.currentTime);
      padGain.gain.linearRampToValueAtTime(0.2, audioCtx.currentTime + 0.8);
      padGain.gain.linearRampToValueAtTime(
        0.001,
        audioCtx.currentTime + TOTAL_DURATION - 0.2
      );
      pad.connect(padGain).connect(masterGain);
      pad.start();
      pad.stop(audioCtx.currentTime + TOTAL_DURATION);
    };

    const scheduleMelody = () => {
      const scale = [0, 3, 5, 7, 10, 12, 15, 12, 7, 5];
      const beat = 0.85;
      scale.forEach((semitone, index) => {
        const osc = audioCtx.createOscillator();
        const gain = audioCtx.createGain();
        const start = audioCtx.currentTime + index * beat;
        const end = start + beat * 0.92;
        const freq = 440 * Math.pow(2, (semitone - 12) / 12);
        osc.type = "sine";
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.001, start);
        gain.gain.linearRampToValueAtTime(0.24, start + 0.05);
        gain.gain.linearRampToValueAtTime(0.001, end);
        osc.connect(gain).connect(masterGain);
        osc.start(start);
        osc.stop(end + 0.05);
      });
    };

    const schedulePercussion = () => {
      const step = 1.6;
      for (
        let t = audioCtx.currentTime + 0.2;
        t < audioCtx.currentTime + TOTAL_DURATION;
        t += step
      ) {
        const clickOsc = audioCtx.createOscillator();
        const clickGain = audioCtx.createGain();
        clickOsc.type = "triangle";
        clickOsc.frequency.setValueAtTime(880, t);
        clickGain.gain.setValueAtTime(0.001, t);
        clickGain.gain.linearRampToValueAtTime(0.15, t + 0.01);
        clickGain.gain.linearRampToValueAtTime(0.001, t + 0.28);
        clickOsc.connect(clickGain).connect(masterGain);
        clickOsc.start(t);
        clickOsc.stop(t + 0.3);
      }
    };

    schedulePad();
    scheduleMelody();
    schedulePercussion();

    return {
      ctx: audioCtx,
      stream: destination.stream,
      stop: async () => {
        destination.disconnect();
        masterGain.disconnect();
        await audioCtx.close();
      },
    };
  }, []);

  const startPlayback = useCallback(
    async (mode: "preview" | "record") => {
      const canvas = canvasRef.current;
      setError(null);

      if (!canvas) {
        setError("Canvas is not available.");
        return;
      }

      if (mode === "record" && typeof MediaRecorder === "undefined") {
        setError("MediaRecorder is not supported in this browser.");
        return;
      }

      try {
        resetCanvasSize(canvas);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Canvas error.");
        return;
      }

      cancelAnimation();
      setElapsed(0);
      setRecordedUrl(null);
      chunksRef.current = [];
      startTimeRef.current = undefined;

      if (mode === "record") {
        try {
          const stream = canvas.captureStream(60);
          const soundtrack = await createSoundtrack();
          soundtrack.stream
            .getAudioTracks()
            .forEach((track) => stream.addTrack(track));

          const mimeTypes = [
            "video/webm;codecs=vp9,opus",
            "video/webm;codecs=vp8,opus",
            "video/webm",
          ];
          const supportedMimeType =
            mimeTypes.find((type) => MediaRecorder.isTypeSupported(type)) ??
            "";

          const recorder = supportedMimeType
            ? new MediaRecorder(stream, { mimeType: supportedMimeType })
            : new MediaRecorder(stream);

          recorderRef.current = recorder;
          soundtrackRef.current = soundtrack;

          recorder.ondataavailable = (event) => {
            if (event.data.size > 0) {
              chunksRef.current.push(event.data);
            }
          };

          recorder.onerror = (event) => {
            console.error(event);
            setError("Recorder error encountered.");
            setStatus("idle");
          };

          recorder.onstop = async () => {
            try {
              await soundtrack.stop();
            } catch (err) {
              console.error(err);
            } finally {
              soundtrackRef.current = null;
            }
            const blob = new Blob(chunksRef.current, { type: "video/webm" });
            const url = URL.createObjectURL(blob);
            setRecordedUrl(url);
            setStatus("rendered");
          };

          recorder.start();
        } catch (err) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to start recording session."
          );
          setStatus("idle");
          return;
        }
      }

      setStatus(mode === "record" ? "recording" : "preview");
      animationFrameRef.current = requestAnimationFrame(handleAnimationStep);
    },
    [cancelAnimation, createSoundtrack, handleAnimationStep, resetCanvasSize]
  );

  const stopPlayback = useCallback(() => {
    cancelAnimation();
    startTimeRef.current = undefined;
    if (status === "recording") {
      recorderRef.current?.stop();
    }
    if (status === "preview") {
      setStatus("idle");
    }
  }, [cancelAnimation, status]);

  useEffect(() => {
    return () => {
      cancelAnimation();
      recorderRef.current?.stop();
      soundtrackRef.current?.stop().catch(() => undefined);
      if (recordedUrl) {
        URL.revokeObjectURL(recordedUrl);
      }
    };
  }, [cancelAnimation, recordedUrl]);

  useEffect(() => {
    const handleResize = () => {
      const canvas = canvasRef.current;
      if (!canvas || status === "idle") return;
      try {
        resetCanvasSize(canvas);
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, [resetCanvasSize, status]);

  const handleDownload = useCallback(() => {
    if (!recordedUrl) return;
    const anchor = document.createElement("a");
    anchor.href = recordedUrl;
    anchor.download = "horus-music-story.webm";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  }, [recordedUrl]);

  const disablePreview = status === "preview" || status === "recording";
  const disableRecord = status === "preview" || status === "recording";

  return (
    <div className="min-h-screen bg-[#040510] text-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-12 px-6 py-12 md:py-16">
        <header className="flex flex-col gap-6 md:flex-row md:items-end md:justify-between">
          <div className="max-w-3xl space-y-4">
            <h1 className="text-4xl font-semibold tracking-tight md:text-5xl">
              Horus Music: A Cinematic Anthem
            </h1>
            <p className="text-lg text-zinc-300 md:text-xl">
              Craft, preview, and export a motion narrative that fuses the mythic
              gaze of Horus with the pulse of modern electronic rhythms.
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 px-5 py-3 text-sm text-zinc-200 backdrop-blur">
            <p className="font-medium uppercase tracking-[0.3em] text-amber-300">
              Total runtime
            </p>
            <p className="text-2xl font-semibold">{TOTAL_DURATION.toFixed(0)}s</p>
          </div>
        </header>

        <main className="grid gap-8 lg:grid-cols-[2fr,1fr] lg:items-start">
          <section className="space-y-6">
            <div className="relative overflow-hidden rounded-3xl border border-white/10 bg-gradient-to-br from-blue-900/50 via-indigo-900/40 to-slate-900/60 shadow-2xl">
              <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top,_rgba(255,193,7,0.2),_transparent_60%)]" />
              <canvas
                ref={canvasRef}
                className="aspect-video w-full"
                width={CANVAS_WIDTH}
                height={CANVAS_HEIGHT}
              />
              <div className="pointer-events-none absolute inset-x-8 bottom-8 flex items-center justify-between rounded-full border border-white/15 bg-black/50 px-5 py-3 text-xs font-medium uppercase tracking-[0.3em] text-amber-200/90 backdrop-blur">
                <span>{SCENES[currentSceneIndex].title}</span>
                <span>{Math.min(elapsed, TOTAL_DURATION).toFixed(1)}s</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => startPlayback("preview")}
                disabled={disablePreview}
                className="flex items-center gap-2 rounded-full bg-amber-400 px-6 py-3 text-sm font-semibold text-black transition hover:bg-amber-300 disabled:cursor-not-allowed disabled:bg-zinc-600 disabled:text-zinc-300"
              >
                <PlayIcon />
                Preview Story
              </button>
              <button
                type="button"
                onClick={() => startPlayback("record")}
                disabled={disableRecord}
                className="flex items-center gap-2 rounded-full border border-amber-400/70 px-6 py-3 text-sm font-semibold text-amber-300 transition hover:border-amber-300 hover:text-amber-200 disabled:cursor-not-allowed disabled:border-zinc-600 disabled:text-zinc-500"
              >
                <VideoIcon />
                Record &amp; Render
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={!recordedUrl}
                className="flex items-center gap-2 rounded-full border border-white/20 px-6 py-3 text-sm font-semibold text-white transition hover:border-amber-400 hover:text-amber-200 disabled:cursor-not-allowed disabled:text-zinc-500"
              >
                <DownloadIcon />
                Download Clip
              </button>
              {status === "recording" && (
                <button
                  type="button"
                  onClick={stopPlayback}
                  className="ml-auto flex items-center gap-2 rounded-full bg-red-500/80 px-6 py-3 text-sm font-semibold text-white transition hover:bg-red-400/80"
                >
                  <StopIcon />
                  Stop Recording
                </button>
              )}
            </div>

            {error && (
              <p className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
                {error}
              </p>
            )}

            {recordedUrl && (
              <div className="space-y-3 rounded-2xl border border-white/10 bg-white/5 p-6 backdrop-blur">
                <h2 className="text-lg font-semibold tracking-tight">
                  Rendered Preview
                </h2>
                <video
                  className="w-full rounded-lg border border-white/10"
                  src={recordedUrl}
                  controls
                />
                <p className="text-sm text-zinc-300">
                  The exported clip captures the full Horus Music journey in webm
                  format, ready for further editing or sharing.
                </p>
              </div>
            )}
          </section>

          <aside className="space-y-6">
            <div className="rounded-3xl border border-white/10 bg-white/5 p-6 backdrop-blur">
              <h2 className="mb-4 text-lg font-semibold tracking-tight text-amber-200">
                Narrative Timeline
              </h2>
              <ol className="space-y-4">
                {SCENES.map((scene, index) => {
                  const sceneStart = SCENES.slice(0, index).reduce(
                    (sum, current) => sum + current.duration,
                    0
                  );
                  const absoluteProgress = Math.max(
                    0,
                    Math.min(
                      1,
                      (elapsed - sceneStart) / Math.max(scene.duration, 0.01)
                    )
                  );
                  const isActive = currentSceneIndex === index;

                  return (
                    <li
                      key={scene.title}
                      className="relative rounded-2xl border border-white/10 bg-black/40 p-4 transition"
                    >
                      <div
                        className="absolute inset-0 rounded-2xl bg-amber-400/10 transition-opacity"
                        style={{ opacity: isActive ? 1 : 0 }}
                      />
                      <div className="relative flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm uppercase tracking-[0.25em] text-amber-300">
                            Scene {index + 1}
                          </p>
                          <h3 className="text-base font-semibold">
                            {scene.title}
                          </h3>
                          <p className="mt-2 text-sm text-zinc-300">
                            {scene.description}
                          </p>
                        </div>
                        <span className="rounded-full border border-white/20 px-3 py-1 text-xs font-medium text-zinc-200">
                          {scene.duration}s
                        </span>
                      </div>
                      <div className="relative mt-4 h-1.5 overflow-hidden rounded-full bg-white/10">
                        <div
                          className="absolute inset-y-0 left-0 bg-gradient-to-r from-amber-300 via-amber-400 to-amber-500 transition-all"
                          style={{ width: `${isActive ? absoluteProgress * 100 : 0}%` }}
                        />
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-amber-400/10 via-amber-300/5 to-amber-200/10 p-6 text-sm text-zinc-200 backdrop-blur">
              <h2 className="mb-3 text-lg font-semibold text-amber-200">
                Export Tips
              </h2>
              <ul className="space-y-2 leading-relaxed">
                <li>
                  The recorder exports `webm` with VP9/Opus for broad post-production
                  compatibility.
                </li>
                <li>
                  Re-record any time to regenerate the score and subtle motion
                  variations.
                </li>
                <li>
                  Use the rendered clip as a motion bed beneath performance or
                  catalogue footage for a complete Horus Music reel.
                </li>
              </ul>
            </div>
          </aside>
        </main>
      </div>
    </div>
  );

  function getSceneInfo(time: number) {
    let accumulator = 0;
    for (let index = 0; index < SCENES.length; index += 1) {
      const scene = SCENES[index];
      const start = accumulator;
      const end = accumulator + scene.duration;
      if (time < end || index === SCENES.length - 1) {
        const sceneElapsed = Math.max(0, time - start);
        const progress = Math.min(
          1,
          sceneElapsed / Math.max(scene.duration, 0.01)
        );
        return { index, progress };
      }
      accumulator = end;
    }
    return { index: 0, progress: 0 };
  }
}

function drawDawnScene(ctx: CanvasRenderingContext2D, progress: number) {
  const gradient = ctx.createLinearGradient(0, 0, 0, CANVAS_HEIGHT);
  gradient.addColorStop(
    0,
    `rgba(${Math.round(14 + progress * 40)}, ${Math.round(
      40 + progress * 100
    )}, 140, 0.95)`
  );
  gradient.addColorStop(1, "rgba(4, 6, 20, 1)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  const sunY = CANVAS_HEIGHT - 200 - progress * 200;
  ctx.beginPath();
  ctx.fillStyle = "rgba(255, 193, 7, 0.9)";
  ctx.arc(CANVAS_WIDTH / 2, sunY, 90, 0, Math.PI * 2);
  ctx.fill();

  drawNile(ctx, progress);
  drawPyramids(ctx, progress);
}

function drawFalconScene(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.fillStyle = "rgba(21, 9, 38, 1)";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  drawGlyphPattern(ctx, progress);
  drawFalcon(ctx, progress);
}

function drawMetropolisScene(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.fillStyle = "rgba(6, 18, 36, 1)";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  drawCity(ctx, progress);
  drawSoundWaves(ctx, progress);
}

function drawStudioScene(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.fillStyle = "rgba(12, 12, 20, 1)";
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);
  drawMixer(ctx, progress);
}

function drawFinaleScene(ctx: CanvasRenderingContext2D, progress: number) {
  const gradient = ctx.createRadialGradient(
    CANVAS_WIDTH / 2,
    CANVAS_HEIGHT / 2,
    50,
    CANVAS_WIDTH / 2,
    CANVAS_HEIGHT / 2,
    500
  );
  gradient.addColorStop(0, "rgba(255, 215, 128, 0.92)");
  gradient.addColorStop(1, "rgba(14, 10, 24, 1)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT);

  ctx.save();
  ctx.translate(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2);
  ctx.scale(1 + progress * 0.12, 1 + progress * 0.12);

  ctx.beginPath();
  ctx.strokeStyle = "rgba(24, 12, 4, 0.45)";
  ctx.lineWidth = 8;
  ctx.arc(0, 0, 180, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.fillStyle = "rgba(25, 10, 9, 0.42)";
  ctx.arc(0, 0, 160, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.fillStyle = "rgba(255, 193, 7, 0.9)";
  ctx.moveTo(-120, 60);
  ctx.lineTo(0, -150);
  ctx.lineTo(120, 60);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = "rgba(14, 10, 24, 1)";
  ctx.beginPath();
  ctx.ellipse(-24, -32, 36, 28, -0.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx.beginPath();
  ctx.arc(-6, -42, 12 + progress * 6, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawOverlay(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.save();
  ctx.globalAlpha = 0.15;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, CANVAS_HEIGHT - 12, CANVAS_WIDTH * progress, 12);
  ctx.restore();
}

function drawNile(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.save();
  ctx.translate(0, CANVAS_HEIGHT - 140);
  const waveHeight = 18;
  ctx.beginPath();
  ctx.moveTo(0, 80);
  for (let x = 0; x <= CANVAS_WIDTH; x += 12) {
    const y =
      80 -
      Math.sin((x / 80) * Math.PI * 2 + progress * Math.PI * 4) * waveHeight;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(CANVAS_WIDTH, 180);
  ctx.lineTo(0, 180);
  ctx.closePath();
  ctx.fillStyle = "rgba(12, 60, 120, 0.9)";
  ctx.fill();
  ctx.restore();
}

function drawPyramids(ctx: CanvasRenderingContext2D, progress: number) {
  const pyramids = [
    { x: 220, height: 180, width: 260 },
    { x: 480, height: 220, width: 320 },
  ];

  pyramids.forEach((pyramid) => {
    ctx.beginPath();
    ctx.moveTo(pyramid.x, CANVAS_HEIGHT - 140);
    ctx.lineTo(
      pyramid.x + pyramid.width / 2,
      CANVAS_HEIGHT - 140 - pyramid.height
    );
    ctx.lineTo(pyramid.x + pyramid.width, CANVAS_HEIGHT - 140);
    ctx.closePath();
    ctx.fillStyle = "rgba(255, 193, 7, 0.42)";
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(
      pyramid.x + pyramid.width / 2,
      CANVAS_HEIGHT - 140 - pyramid.height
    );
    ctx.lineTo(
      pyramid.x + pyramid.width / 2,
      CANVAS_HEIGHT -
        140 -
        pyramid.height * (0.32 + progress * 0.45)
    );
    ctx.strokeStyle = "rgba(255, 255, 255, 0.32)";
    ctx.lineWidth = 3;
    ctx.stroke();
  });
}

function drawGlyphPattern(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.save();
  ctx.translate(0, -progress * 30);
  GLYPH_POINTS.forEach((point) => {
    const size = 24 + Math.sin(progress * Math.PI * 4 + point.phase) * 6;
    ctx.strokeStyle = "rgba(255, 215, 128, 0.25)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(point.x - size / 2, point.y);
    ctx.lineTo(point.x, point.y - size / 2);
    ctx.lineTo(point.x + size / 2, point.y);
    ctx.lineTo(point.x, point.y + size / 2);
    ctx.closePath();
    ctx.stroke();
  });
  ctx.restore();
}

function drawFalcon(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.save();
  ctx.translate(CANVAS_WIDTH / 2, CANVAS_HEIGHT / 2 - 40 - progress * 40);
  ctx.scale(1 + progress * 0.1, 1 + progress * 0.1);
  ctx.rotate(Math.sin(progress * Math.PI) * 0.04);

  const wingSpan = 260;
  const wingCurve = Math.sin(progress * Math.PI * 2) * 40 + 120;

  ctx.beginPath();
  ctx.moveTo(-wingSpan / 2, wingCurve);
  ctx.quadraticCurveTo(-wingSpan / 3, wingCurve - 140, 0, -80);
  ctx.quadraticCurveTo(wingSpan / 3, wingCurve - 140, wingSpan / 2, wingCurve);
  ctx.lineTo(0, 130);
  ctx.closePath();
  ctx.fillStyle = "rgba(255, 215, 128, 0.8)";
  ctx.fill();

  ctx.beginPath();
  ctx.arc(-30, -40, 22, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(20, 10, 12, 0.95)";
  ctx.fill();

  ctx.beginPath();
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  ctx.arc(-18, -46, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCity(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.save();
  ctx.translate(0, CANVAS_HEIGHT - 160);

  CITY_BUILDINGS.forEach((building, index) => {
    const swayOffset =
      Math.sin(progress * Math.PI * 2 + index * 0.5) * building.sway;
    ctx.fillStyle = `rgba(12, 40, 70, ${building.layerOpacity.toFixed(2)})`;
    ctx.fillRect(
      building.x,
      -building.height - swayOffset,
      building.width,
      building.height + swayOffset
    );
  });

  ctx.restore();
}

function drawSoundWaves(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.save();
  ctx.translate(0, CANVAS_HEIGHT / 2);
  const layers = 5;
  for (let layer = 0; layer < layers; layer += 1) {
    ctx.beginPath();
    ctx.lineWidth = 2 + layer;
    ctx.strokeStyle = `rgba(255, 193, 7, ${0.25 - layer * 0.04})`;
    for (let x = 0; x <= CANVAS_WIDTH; x += 12) {
      const amplitude = 60 - layer * 12;
      const y =
        Math.sin((x / CANVAS_WIDTH) * Math.PI * 4 + progress * Math.PI * 2) *
        amplitude;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

function drawMixer(ctx: CanvasRenderingContext2D, progress: number) {
  ctx.save();
  ctx.translate(0, CANVAS_HEIGHT - 240);

  const laneCount = 6;
  const laneWidth = CANVAS_WIDTH / laneCount;
  for (let i = 0; i < laneCount; i += 1) {
    ctx.fillStyle = "rgba(22, 22, 40, 1)";
    ctx.fillRect(i * laneWidth + 20, -220, laneWidth - 40, 220);

    const sliderHeight = 140;
    const sliderY =
      -40 - Math.sin(progress * Math.PI * 2 + i) * 60 - i * 4 + progress * 12;

    ctx.fillStyle = "rgba(255, 193, 7, 0.85)";
    ctx.fillRect(i * laneWidth + laneWidth / 2 - 8, sliderY, 16, sliderHeight);

    ctx.fillStyle = "rgba(255, 255, 255, 0.08)";
    for (let mark = 0; mark < 8; mark += 1) {
      ctx.fillRect(i * laneWidth + 26, -200 + mark * 24, laneWidth - 52, 2);
    }
  }
  ctx.restore();
}

function PlayIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-4 w-4 fill-current"
    >
      <path d="M5 3.5v13l11-6.5-11-6.5z" />
    </svg>
  );
}

function VideoIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 fill-current"
    >
      <path d="M4 6h11a2 2 0 0 1 2 2v1.382l3.105-1.863A1 1 0 0 1 22 8.382v7.236a1 1 0 0 1-1.895.863L17 14.618V16a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2zm0 2v8h11V8H4z" />
    </svg>
  );
}

function DownloadIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 fill-current"
    >
      <path d="M12 3a1 1 0 0 1 1 1v9.586l2.293-2.293a1 1 0 1 1 1.414 1.414l-4.001 4a1 1 0 0 1-1.412 0l-4.001-4a1 1 0 0 1 1.414-1.414L11 13.586V4a1 1 0 0 1 1-1z" />
      <path d="M5 20a1 1 0 1 1 0-2h14a1 1 0 1 1 0 2H5z" />
    </svg>
  );
}

function StopIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      className="h-4 w-4 fill-current"
    >
      <rect x="5" y="5" width="10" height="10" rx="1.5" />
    </svg>
  );
}
