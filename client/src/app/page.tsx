import GameCanvas from "@/components/GameCanvas";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col items-center justify-center gap-6 px-4 py-8">
      <header className="w-full max-w-[800px] space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
          AI Game Master
        </h1>
        <p className="text-sm text-slate-400">
          Use <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">W</kbd>{" "}
          <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">A</kbd>{" "}
          <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">S</kbd>{" "}
          <kbd className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-slate-200">D</kbd>{" "}
          to move your square. Open this page in a second tab to watch live updates.
        </p>
      </header>

      <GameCanvas />
    </main>
  );
}
