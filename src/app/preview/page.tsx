import { PreviewWorkbench } from '../../components/PreviewWorkbench';
import { demos } from '../../lib/demos';

export default async function PreviewPage({
  searchParams,
}: {
  searchParams?: Promise<{ demo?: string }>;
}) {
  const params = searchParams ? await searchParams : undefined;
  const parsed = params?.demo !== undefined ? Number.parseInt(params.demo, 10) : 0;
  const initialDemo =
    Number.isInteger(parsed) && parsed >= 0 && parsed < demos.length ? parsed : 0;
  return <PreviewWorkbench demos={demos} initialDemo={initialDemo} />;
}
