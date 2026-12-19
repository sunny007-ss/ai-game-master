import GameCanvas from "@/components/GameCanvas";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-4 px-4 py-4 lg:px-6 lg:py-5">
      <GameCanvas />
    </main>
  );
}
