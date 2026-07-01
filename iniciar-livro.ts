import type { VercelRequest, VercelResponse } from "@vercel/node";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import { temaDoDia } from "../../lib/temas";
import { proximaEtapa } from "../../lib/qstash";

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
const supabase = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

export const ESTILO = "aquarela fofo, estilo livro infantil clássico, cores suaves, traços delicados, sem texto na imagem";

type Pagina = { numero_pagina: number; texto_pagina: string; prompt_imagem: string };

async function gerarHistoriaEPrompts(tema: string) {
  const instrucao = `
Cria uma história infantil curta (para crianças de 4 a 8 anos) sobre: "${tema}".
A história deve ter exatamente 24 páginas, mais uma capa.
Responde APENAS em JSON válido, sem markdown, sem texto extra, no formato:
{
  "titulo": "...",
  "sinopse": "...",
  "capa_prompt": "...",
  "paginas": [
    { "numero_pagina": 1, "texto_pagina": "...", "prompt_imagem": "..." },
    ...
  ]
}
Cada "texto_pagina" deve ter 1 a 3 frases simples, em português.
Cada "prompt_imagem" e "capa_prompt" devem descrever a cena visualmente em inglês, detalhado,
em formato retrato (vertical, proporção A4), no estilo: ${ESTILO}.
"capa_prompt" deve ser uma cena de capa marcante com espaço reservado no topo para o título do livro.
Mantém os personagens visualmente consistentes (mesma aparência) em todos os prompts, incluindo a capa.
`.trim();

  const response = await ai.models.generateContent({ model: "gemini-2.5-flash", contents: instrucao });
  const raw = response.text?.trim().replace(/^```json/, "").replace(/```$/, "") ?? "";
  return JSON.parse(raw) as { titulo: string; sinopse: string; capa_prompt: string; paginas: Pagina[] };
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.headers.authorization !== `Bearer ${process.env.CRON_SECRET}`) {
    return res.status(401).json({ error: "unauthorized" });
  }

  try {
    const tema = temaDoDia();
    const { titulo, sinopse, capa_prompt, paginas } = await gerarHistoriaEPrompts(tema);

    const { data: livro, error: erroLivro } = await supabase
      .from("livros_infantis")
      .insert({ tema, titulo, sinopse, estilo_visual: ESTILO, capa_prompt })
      .select()
      .single();
    if (erroLivro) throw erroLivro;

    // Grava as 24 páginas já com texto e prompt, mas sem imagem ainda
    const { error: erroPaginas } = await supabase.from("livro_paginas").insert(
      paginas.map((p) => ({
        livro_id: livro.id,
        numero_pagina: p.numero_pagina,
        texto_pagina: p.texto_pagina,
        prompt_imagem: p.prompt_imagem,
      }))
    );
    if (erroPaginas) throw erroPaginas;

    // Dispara a fila: primeiro item é a capa
    await proximaEtapa("/api/worker/gerar-item", { livro_id: livro.id, tipo: "capa" });

    return res.status(200).json({ ok: true, livro_id: livro.id, titulo, mensagem: "fila iniciada" });
  } catch (err: any) {
    console.error(err);
    return res.status(500).json({ error: err.message ?? "erro desconhecido" });
  }
}
