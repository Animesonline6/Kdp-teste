export const TEMAS = [
  "uma menina que descobre que pode falar com as plantas do jardim",
  "um golfinho pequeno que tem medo do mar profundo",
  "um menino que ganha um lápis mágico que dá vida aos desenhos",
  "uma raposa que perdeu a cor do seu pelo e vai atrás dela",
  "gêmeos que encontram uma porta escondida na biblioteca da escola",
  "um dragão bebé que só sabe soprar bolhas de sabão em vez de fogo",
  "uma nuvem que quer aprender a chover pela primeira vez",
  "um robô de brinquedo que sonha em ser um super-herói de verdade",
  "uma formiga que decide explorar o mundo além do formigueiro",
  "um urso que hiberna e perde o aniversário do melhor amigo",
  "uma estrela do céu que cai na Terra e precisa voltar para casa",
  "um peixinho dourado que sonha em ver o oceano",
];

export function temaDoDia(): string {
  const dia = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
  let hash = 0;
  for (let i = 0; i < dia.length; i++) {
    hash = (hash * 31 + dia.charCodeAt(i)) >>> 0;
  }
  return TEMAS[hash % TEMAS.length];
}
