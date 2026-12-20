import { lookup, validId, isNetwork } from '../../../../lib/contracts';
export const runtime = 'nodejs';
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const network = new URL(req.url).searchParams.get('network') ?? 'testnet';
  if (!validId(id) || !isNetwork(network))
    return Response.json(
      { error: 'Enter a contract ID or 64-digit Wasm hash and select a supported network.' },
      { status: 400 },
    );
  try {
    const data = await lookup(id, network);
    return data
      ? Response.json(data)
      : Response.json({ error: 'Contract or Wasm not found on ' + network + '.' }, { status: 404 });
  } catch {
    return Response.json({ error: 'Stellar RPC unavailable. Try again later.' }, { status: 503 });
  }
}
