import GameCanvas from "@/components/GameCanvas";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-5 px-4 py-6 lg:px-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center rounded-md bg-cyan-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider text-cyan-300 ring-1 ring-inset ring-cyan-500/30">
              SECTOR 7
            </span>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
              AI Mystery Escape Room
            </h1>
          </div>
          <p className="text-sm text-slate-400">
            Move with{" "}
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">
              W
            </kbd>{" "}
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">
              A
            </kbd>{" "}
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">
              S
            </kbd>{" "}
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">
              D
            </kbd>
            , approach an object, and press{" "}
            <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-cyan-300">
              E
            </kbd>{" "}
            to investigate or question Dr. Vance. Open a second tab to cooperate in real time.
          </p>
        </div>
      </header>

      <GameCanvas />
    </main>
  );
}
