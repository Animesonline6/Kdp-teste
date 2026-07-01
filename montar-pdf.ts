import type { VercelRequest, VercelResponse } from "@vercel/node";
import { createClient } from "@supabase/supabase-js";
import { PDFDocument } from "pdf-lib";
import { Receiver } from "@upstash/qstash";

const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const receiver = new Receiver({
  currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY!,
  nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY!,
});

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;

async function baixarImagem(url: string): Promise<Buffer> {
  const resp = await fetch(url);
  return Buffer.from(await resp.arrayBuffer());
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const assinatura = req.headers["upstash-signature"] as string | undefined;
  const corpoBruto = JSON.stringify(req.body);
  try {
    const valido = await receiver.verify({ signature: assinatura ?? "", body: corpoBruto });
    if (!valido) return res.status(401).json({ error: "assinatura inválida" });
  } catch {
    return res.status(401).json({ error: "assinatura inválida" });
  }

  const { livro_id } = req.body as { livro_id: string };

  try {
    const { data: livro, error: erroLivro } = await supabase
      .from("livros_infantis")
      .select("capa_url")
      .eq("id", livro_id)
      .single();
    if (erroLivro) throw erroLivro;

    const { data: paginas, error: erroPaginas } = await supabase
      .from("livro_paginas")
      .select("numero_pagina, imagem_url")
      .eq("livro_id", livro_id)
      .order("numero_pagina", { ascending: true });
    if (erroPaginas) throw erroPaginas;

    const pdf = await PDFDocument.create();

    const urls = [livro.capa_url, ...paginas.map((p) => p.imagem_url)];
    for (const url of urls) {
      if (!url) continue;
      const buffer = await baixarImagem(url);
      const png = await pdf.embedPng(buffer);
      const page = pdf.addPage([A4_WIDTH, A4_HEIGHT]);
      page.drawImage(png, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
    }

    const pdfBuffer = Buffer.from(await pdf.save());
    const caminhoPdf = `${livro_id}/livro.pdf`;
    const { error: erroUpload } = await supabase.storage
      .from("livros-infantis")
      .upload(caminhoPdf, pdfBuffer, { contentType: "application/pdf", upsert: true });
    if (erroUpload) throw erroUpload;

    const { data: pdfUrl } = supabase.storage.from("livros-infantis").getPublicUrl(caminhoPdf);
    await supabase.from("livros_infantis").update({ pdf_url: pdfUrl.publicUrl }).eq("id", livro_id);

    return res.status(200).json({ ok: true, livro_id, pdf_url: pdfUrl.publicUrl });
  } catch (err: any) {
    console.error(err);
    return res.status(500).json({ error: err.message ?? "erro desconhecido" });
  }
}
