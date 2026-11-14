import { SessionView } from "@/components/Canvas/SessionView";

export default async function SessionPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ debug?: string }>;
}) {
  const [{ id }, { debug }] = await Promise.all([params, searchParams]);
  return <SessionView sessionId={id} debug={debug === "1"} />;
}
