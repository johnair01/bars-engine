/** An explicitly addressed existing ordinary BAR; never fall through to a new draft. */
export const ordinarySourceId = (game: string): string | undefined => /^bar-native-(c[a-z0-9]{24})$/.exec(game)?.[1]
export const isOrdinarySourceGame = (game: string) => game.startsWith('bar-native-')
