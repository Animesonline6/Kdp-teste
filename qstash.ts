import { Client } from "@upstash/qstash";

const qstash = new Client({ token: process.env.QSTASH_TOKEN! });

// Publica uma mensagem que vai chamar `caminho` no teu próprio site daqui a `delaySegundos`.
export async function proximaEtapa(caminho: string, body: unknown, delaySegundos = 1) {
  const baseUrl = process.env.SITE_URL!; // ex: https://teusite.vercel.app
  await qstash.publishJSON({
    url: `${baseUrl}${caminho}`,
    body,
    delay: delaySegundos,
    retries: 3,
  });
}
