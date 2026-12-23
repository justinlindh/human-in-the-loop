// What a staged prop says for itself when its event was settled with no card (quietEvent), as a small note
// over the prop: one line per choice, by event. An event without an entry shows its prop alone.
export const QUIET_CAPTIONS = {
  incubator_house: [
    'A mentor offered us his house. We moved in.',
    'A mentor offered us his house. We kept the garage.',
    'A mentor offered us his house. We haggled.',
  ],
};
export const quietCaption = (e) => QUIET_CAPTIONS[e.eventId]?.[e.choice] ?? null;
