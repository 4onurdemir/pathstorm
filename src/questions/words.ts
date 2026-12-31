/** Words of the question list in both languages. Assumptions, steps and harm come from the map, in the map's language. */
import type { Lang } from '../cli/text.ts'

const en = {
  assumption: (s: string) => `Can we rely on this? ${s}`,
  again: (step: string) => `What should happen when this comes a second time? ${step}`,
  late: (step: string, after: string) => `First this happened: ${after}. What should happen when this comes only now? ${step}`,
  end: (step: string) => `What should the user see when it ends like this? ${step}`,
  whyAssumption: (harm: string) => `Why it matters: if not, this can happen: ${harm}`,
  whyNoRule: 'Why it matters: no rule says it, so the map cannot tell how much harm it does.',
  shortest: 'Shortest order', options: 'Options',
  rely: 'Yes: it stays as it is on the map.', guard: 'No: a protection is needed; the map has none for this.',
  none: 'The map leaves no question open.',
  more: (n: number) => `${n} more ${n === 1 ? 'question' : 'questions'}. To see all: --count <n>`,
  technical: (n: number) => `${n} more open ${n === 1 ? 'point is' : 'points are'} about the program's own steps or repeats inside an outside service; --json lists them under "technical". Settle them in the design; ask the user only where people would notice a difference.`,
  unexamined: (s: string, why: string) => `Could not be tried without this assumption: "${s}" (${why})`,
  notCovered: (n: number) => `The map leaves out ${n} ${n === 1 ? 'thing' : 'things'} by its own words ("notCovered"). No question could be made from them; if one waits for a decision, ask it as well.`,
}
export type QuestionWords = typeof en

const tr: QuestionWords = {
  assumption: (s) => `Buna güvenebilir miyiz? ${s}`,
  again: (step) => `Şu ikinci kez gelirse ne olmalı? ${step}`,
  late: (step, after) => `Önce şu oldu: ${after}. Şu ancak şimdi gelirse ne olmalı? ${step}`,
  end: (step) => `İş şöyle biterse kullanıcı ne görmeli? ${step}`,
  whyAssumption: (harm) => `Neden önemli: Güvenemezsek şu olabilir: ${harm}`,
  whyNoRule: 'Neden önemli: Hiçbir kural bunu söylemiyor, zararının büyüklüğü haritadan belli olmuyor.',
  shortest: 'En kısa sıra', options: 'Seçenekler',
  rely: 'Evet: haritadaki gibi kalır.', guard: 'Hayır: bir önlem gerekir, haritada bunun için önlem yok.',
  none: 'Harita açık soru bırakmıyor.',
  more: (n) => `${n} soru daha var. Hepsi için: --count <n>`,
  technical: (n) => `${n} açık nokta daha programın kendi adımlarıyla ya da dış servisteki tekrarlarla ilgili; --json bunları "technical" altında listeler. Bunları tasarımda çöz; yalnız insanların fark edeceği bir ayrım varsa kullanıcıya sor.`,
  unexamined: (s, why) => `Şu varsayım olmadan denenemedi: "${s}" (${why})`,
  notCovered: (n) => `Harita ${n} konuyu kendi sözüyle dışarıda bırakıyor ("notCovered"). Bunlardan soru çıkarılamadı; içlerinde karar bekleyen varsa onu da sor.`,
}
export const questionWords: Record<Lang, QuestionWords> = { en, tr }
