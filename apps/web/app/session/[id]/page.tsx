import Link from "next/link";

export default async function SessionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main className="paper">
      <div className="shell">
        <h1>Session</h1>
        <p className="lede">The notebook canvas arrives in Phase 1.</p>
        <p className="status">Session id: {id}</p>
        <p>
          <Link href="/">Back home</Link>
        </p>
      </div>
    </main>
  );
}
