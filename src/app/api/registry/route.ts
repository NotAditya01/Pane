import { registry } from '../../../lib/registry-fs';
export const runtime = 'nodejs';
export function GET() {
  return Response.json(registry());
}
