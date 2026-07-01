import type { VercelRequest, VercelResponse } from "@vercel/node";
import { GoogleGenAI, Modality } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { Receiver } from "@upstash/qstash";
import { proximaEtapa } from "../../lib/qstash";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
const receiver = new Receiver({
  currentSigningKey: process.env.QSTASH_CURRENT_SIGNING_KEY!,
  nextSigningKey: process.env.QSTASH_NEXT_SIGNING_KEY!,
});
const IMAGE_CONFIG = { aspectRatio: "3:4" as const };
const TOTAL_PAGINAS = 24;

type Body = { livro_id: string; tipo: "capa" | "pagina"; numero_pagina?: number };

async function gerarImagem(prompt: string): Promise<Buffer> {
  const response = await ai.models.generateContent({
    model: "gemini-2.5-flash-image",
    contents: prompt,
    config: { responseModalities: [Modality.TEXT, Modality.IMAGE], imageConfig: IMAGE_CONFIG },
  });
  const parts = response.candidates?.[0]?.content?.parts ?? [];
  const imagePart = parts.find((p: any) => p.inlineData?.mimeType?.startsWith("image/"));
  if (!imagePart?.inlineData?.data) throw new Error("Gemini não devolveu imagem para: " + prompt);
  return Buffer.from(imagePart.inlineData.data, "base64");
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

  const { livro_id, tipo, numero_pagina } = req.body as Body;

  try {
    if (tipo === "capa") {
      const { data: livro, error } = await supabase
        .from("livros_infantis")
        .select("capa_prompt")
        .eq("id", livro_id)
        .single();
      if (error) throw error;

      const buffer = await gerarImagem(livro.capa_prompt);
      const caminho = `${livro_id}/capa.png`;
      const { error: erroUpload } = await supabase.storage
        .from("livros-infantis")
        .upload(caminho, buffer, { contentType: "image/png", upsert: true });
      if (erroUpload) throw erroUpload;
      const { data: url } = supabase.storage.from("livros-infantis").getPublicUrl(caminho);
      await supabase.from("livros_infantis").update({ capa_url: url.publicUrl }).eq("id", livro_id);

      // Próxima etapa: página 1
      await proximaEtapa("/api/worker/gerar-item", { livro_id, tipo: "pagina", numero_pagina: 1 });
      return res.status(200).json({ ok: true, etapa: "capa" });
    }

    if (tipo === "pagina" && numero_pagina) {
      const { data: pagina, error } = await supabase
        .from("livro_paginas")
        .select("prompt_imagem")
        .eq("livro_id", livro_id)
        .eq("numero_pagina", numero_pagina)
        .single();
      if (error) throw error;

      const buffer = await gerarImagem(pagina.prompt_imagem);
      const caminho = `${livro_id}/pagina-${numero_pagina}.png`;
      const { error: erroUpload } = await supabase.storage
        .from("livros-infantis")
        .upload(caminho, buffer, { contentType: "image/png", upsert: true });
      if (erroUpload) throw erroUpload;
      const { data: url } = supabase.storage.from("livros-infantis").getPublicUrl(caminho);
      await supabase
        .from("livro_paginas")
        .update({ imagem_url: url.publicUrl })
        .eq("livro_id", livro_id)
        .eq("numero_pagina", numero_pagina);

      if (numero_pagina < TOTAL_PAGINAS) {
        await proximaEtapa("/api/worker/gerar-item", {
          livro_id,
          tipo: "pagina",
          numero_pagina: numero_pagina + 1,
        });
      } else {
        // Todas as páginas prontas: monta o PDF final
        await proximaEtapa("/api/worker/montar-pdf", { livro_id });
      }
      return res.status(200).json({ ok: true, etapa: `pagina-${numero_pagina}` });
    }

    return res.status(400).json({ error: "corpo inválido" });
  } catch (err: any) {
    console.error(err);
    return res.status(500).json({ error: err.message ?? "erro desconhecido" });
  }
}
