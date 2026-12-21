import { browserKeyValue, DraftVault } from '../data/offlineDrafts';

/** One encrypted draft vault per browser tab session; wiped on sign-out. */
export const draftVault = new DraftVault(browserKeyValue());
