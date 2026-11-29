import { useEffect, useState } from "react";

interface SplashScreenProps {
  onDone: () => void;
}

export function SplashScreen({ onDone }: SplashScreenProps) {
  const [step, setStep] = useState(1);
  const [fading, setFading] = useState(false);

  useEffect(() => {
    const t1 = setTimeout(() => setStep(2), 220);
    const t2 = setTimeout(() => setStep(3), 460);
    const t3 = setTimeout(() => setFading(true), 780);
    const t4 = setTimeout(() => onDone(), 1020);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
      clearTimeout(t4);
    };
  }, [onDone]);

  const progress = step === 1 ? 35 : step === 2 ? 72 : 100;

  return (
    <div
      onClick={onDone}
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-zinc-950/95 backdrop-blur-sm transition-opacity duration-200 select-none ${
        fading ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      <div className="w-[620px] max-w-[94vw] h-[320px] rounded-xl overflow-hidden shadow-2xl border border-cyan-500/25 grid grid-cols-5 text-white bg-[#071022]">
        {/* Left QubaLabs Publisher Panel */}
        <div className="col-span-2 p-6 flex flex-col items-center justify-center border-r border-cyan-500/15 bg-[#09152b]">
          <img
            src="/qubalabs-logo.png"
            alt="QubaLabs"
            className="w-28 h-28 rounded-xl object-cover border border-cyan-400/20 shadow-lg"
          />
          <div className="mt-3 text-[10px] font-mono-code tracking-wider text-cyan-300 text-center">
            PUBLISHED BY QUBALABS
          </div>
        </div>

        {/* Right LDBM Startup Checklist Panel */}
        <div className="col-span-3 p-6 flex flex-col justify-between">
          <div>
            <span className="text-[10px] font-mono-code px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/20">
              TAURI v2 • RUST
            </span>
            <div className="text-3xl font-extrabold mt-2 tracking-tight text-white">
              LDBM <span className="text-sm font-normal text-cyan-400">v0.1.0</span>
            </div>
            <div className="text-xs text-slate-400 mt-1">
              Lite Database Manager for PostgreSQL, MySQL &amp; SQLite
            </div>
          </div>

          <div className="space-y-1.5 text-[11px] font-mono-code text-slate-300">
            <div className="flex items-center gap-2">
              <span className="text-emerald-400">✓</span> WebView2 Runtime Ready
            </div>
            <div className="flex items-center gap-2">
              <span className={step >= 2 ? "text-emerald-400" : "text-cyan-400"}>
                {step >= 2 ? "✓" : "▸"}
              </span>
              Windows Credential Manager
            </div>
            <div className="flex items-center gap-2">
              <span className={step >= 3 ? "text-emerald-400" : "text-cyan-400"}>
                {step >= 3 ? "✓" : "▸"}
              </span>
              Loading Connection Tree...
            </div>
          </div>

          <div className="space-y-1">
            <div className="h-1 w-full bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-sky-500 to-cyan-300 transition-all duration-300"
                style={{ width: `${progress}%` }}
              />
            </div>
            <div className="text-[10px] text-slate-500 text-right font-mono-code">
              Click anywhere to skip
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
