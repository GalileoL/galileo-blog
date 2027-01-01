import source from '../../../components/FieldScene.tsx?raw';

export function GET() {
  return new Response(source, { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
}
