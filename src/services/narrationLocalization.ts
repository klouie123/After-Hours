import type { PublicNarratorEvent } from '../../shared/types.ts';

export type NarratorLanguage = 'en' | 'fil';

export interface LocalizedNarration {
  title: string;
  lines: string[];
}

/**
 * Natural Filipino (Tagalog) psychological-thriller narration templates.
 * Written for calm, controlled, unsettling delivery — NOT literal word-for-word translation.
 * Falls back cleanly to the server-authoritative English event text if a key is unrecognized.
 */
const FILIPINO_TEMPLATES: Record<
  string,
  (params: Record<string, string | number | boolean>) => LocalizedNarration
> = {
  lobby_open: (p) => ({
    title: 'After Hours',
    lines: [
      `Bukas na ang silid ${String(p.roomCode ?? '')} para sa mga inimbitahang panauhin.`,
      'Pumuwesto na, pumili ng sagisag, at maghanda bago dumilim.',
    ],
  }),
  role_assignment: () => ({
    title: 'Selyado na ang mga Sobre',
    lines: [
      'Bawat isa ay may sariling lihim na katauhan.',
      'Takpan ang iyong screen bago silipin ang baraha. Itago ito agad pagkatapos.',
    ],
  }),
  role_briefing: () => ({
    title: 'Pribadong Paalala',
    lines: [
      'Basahin nang tahimik ang iyong papel, kakayahan, at layunin.',
      'Kapag handa na ang lahat, sisimulan natin ang unang gabi.',
    ],
  }),
  night_intro_first: () => ({
    title: 'Natahimik ang Buong Bayan',
    lines: [
      'Bumaba na ang gabi. Walang katao-tao sa labas.',
      'Sa likod ng mga saradong pinto, may mga desisyong hindi na mababawi.',
    ],
  }),
  night_intro_repeat: (p) => ({
    title: `Ika-${String(p.dayNumber ?? '')} na Gabi`,
    lines: [
      'Humina muli ang mga ilaw sa pasilyo.',
      'Manatiling tahimik. Ang dilim lamang ang nakaaalam ng totoo.',
    ],
  }),
  night_whisper: (p) => {
    const variants: LocalizedNarration[] = [
      {
        title: 'Sa Gitna ng Dilim',
        lines: [
          'Isang sandali ang lumipas. Sa hindi mo nakikita, may kumikilos.',
          'Huwag lumingon sa katabi mo.',
        ],
      },
      {
        title: 'Sa Gitna ng Dilim',
        lines: [
          'Nagpapatuloy ang gabi. Walang nakakaalam sa nangyayari sa kabilang pinto.',
          'Ang pasensya ang naglalantad sa pilit itinatago.',
        ],
      },
      {
        title: 'Sa Gitna ng Dilim',
        lines: [
          'May mga yabag na tumigil sa pasilyo… saka nawala.',
          'Maghintay nang tahimik hanggang sumikat ang araw.',
        ],
      },
      {
        title: 'Sa Gitna ng Dilim',
        lines: [
          'Kumukurap ang kandila kahit walang hangin.',
          'Huwag magtiwala sa sulyap. Huwag magtiwala sa bulong.',
        ],
      },
      {
        title: 'Sa Gitna ng Dilim',
        lines: [
          'Tila humahaba ang bawat minuto sa anino ng bahay.',
          'May gising pa. May naghihintay pa.',
        ],
      },
    ];
    const idx = Math.abs(Number(p.variant ?? 0)) % variants.length;
    return variants[idx];
  },
  morning_peaceful: (p) => ({
    title: `Umaga ng Ika-${String(p.dayNumber ?? '')} na Araw`,
    lines: [
      'Sumapit na ang unang liwanag.',
      'Laking gulat ng lahat — buo pa rin ang grupo sa umagang ito.',
      'Pero hindi pa tapos ang panganib.',
    ],
  }),
  morning_deaths: (p) => ({
    title: `Umaga ng Ika-${String(p.dayNumber ?? '')} na Araw`,
    lines: [
      'Dumating na ang umaga… pero hindi lahat ay nagising.',
    ],
  }),
  morning_key_crew_loss: (p) => ({
    title: `Umaga ng Ika-${String(p.dayNumber ?? '')} na Araw`,
    lines: [
      'Dumating na ang umaga… pero hindi lahat ay nagising.',
      'Isang mahalagang kasapi ng crew ang pinaslang kagabi. Malaki ang mawawala sa inyo.',
    ],
  }),
  discussion_start: () => ({
    title: 'Nagtitipon ang Konseho',
    lines: [
      'Sabihin ang kaya mong ibahagi. Pagdudahan ang bawat pananahimik.',
      'Kapag tumunog ang kampana, isang lihim at pinal na boto ang ihahain ng bawat isa.',
    ],
  }),
  voting_start: () => ({
    title: 'Ihain ang Iyong Boto',
    lines: [
      'Umiigting ang katahimikan sa hapag ng konseho.',
      'Lihim at hindi na mababago ang iyong boto. Ang pasya lamang ang ihahayag.',
    ],
  }),
  execution_tie: () => ({
    title: 'Nahati ang Konseho',
    lines: [
      'Pantay ang naging bilangan ng mga boto.',
      'Walang aalis sa bulwagan ngayong gabi.',
    ],
  }),
  execution_none: () => ({
    title: 'Walang Napagpasyahan',
    lines: [
      'Walang malinaw na hatol mula sa konseho.',
      'Walang mapapaalis ngayong araw.',
    ],
  }),
  execution_eliminated: (p) => ({
    title: 'Selyado na ang Hatol',
    lines: [
      `Nagpasya na ang konseho. Pinaalis si ${String(p.name ?? 'isang panauhin')} sa bulwagan.`,
    ],
  }),
  pause: (p) => ({
    title: 'Pansamantalang Tumigil ang Oras',
    lines: [
      'Itinigil muna ang kuwento. Magpahinga sandali bago tayo magpatuloy.',
      `Ipinahinto ni ${String(p.pausedByName ?? 'isang manlalaro')}.`,
    ],
  }),
  game_over_crew: () => ({
    title: 'Sa mga Buhay ang Umaga',
    lines: ['Tapos na ang laro. Nabuksan na ang lahat ng lihim na sobre.'],
  }),
  game_over_imposter: () => ({
    title: 'Inangkin ng Dilim ang Bahay',
    lines: ['Tapos na ang laro. Nabuksan na ang lahat ng lihim na sobre.'],
  }),
  game_over_none: () => ({
    title: 'Bumukas na ang Bakal na Tarangkahan',
    lines: ['Tapos na ang laro. Nabuksan na ang lahat ng lihim na sobre.'],
  }),
};

/**
 * Returns localized narration title & lines while preserving dynamic server-authoritative lines
 * (such as deceased player names or revealed identities when revealRoleOnElimination is enabled).
 */
export function localizeNarratorEvent(
  event: PublicNarratorEvent,
  language: NarratorLanguage
): LocalizedNarration {
  if (language === 'en' || !event.templateKey) {
    return { title: event.title, lines: event.lines };
  }
  const builder = FILIPINO_TEMPLATES[event.templateKey];
  if (!builder) {
    return { title: event.title, lines: event.lines };
  }
  const localized = builder(event.templateParams ?? {});
  // For morning death reports and execution elimination, append server-authoritative detail lines
  // so names/revealed roles stay accurate across both languages without duplicating teasers.
  if (event.templateKey === 'morning_deaths' || event.templateKey === 'morning_key_crew_loss') {
    const detailLines = event.lines.filter(
      (line, idx) =>
        idx > 0 &&
        line !== 'A key member of the crew has been assassinated. Their absence may change everything.'
    );
    return {
      title: localized.title,
      lines: [localized.lines[0], ...detailLines, ...(localized.lines[1] ? [localized.lines[1]] : [])],
    };
  }
  if (event.templateKey === 'execution_eliminated') {
    const extraReveal = event.lines.slice(1).map((line) => {
      if (line.startsWith('Revealed identity: ')) {
        return `Ibinunyag na pagkakakilanlan: ${line.slice('Revealed identity: '.length)}`;
      }
      if (line === 'Their true allegiance remains shrouded.') {
        return 'Nananatiling nakakubli ang kanilang tunay na panig.';
      }
      return line;
    });
    return {
      title: localized.title,
      lines: [localized.lines[0], ...extraReveal],
    };
  }
  if (event.templateKey.startsWith('game_over_')) {
    return {
      title: localized.title,
      lines: [event.lines[0], localized.lines[0]],
    };
  }
  return localized;
}
