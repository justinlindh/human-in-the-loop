// Which launches the new screen marks with a note instead of the card that stops the clock.
// Pure, with no DOM, so pacing code can import it too.

// e is the sim's launch event.
export const launchHasNoCard = (e) => e.type === 'launch' && e.card === false;

// A new product that gets no card. An update never had one, so it does not count.
export const quietNewLaunch = (e, s) => launchHasNoCard(e) && s.products.find((p) => p.id === e.productId)?.version === 1;
