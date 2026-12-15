// Calrunia's Workbench project (Workbench Apache-2.0 + Commons Clause; local editor only): the trade deck
// (/calrunia/deck) and the living ship (/calrunia/arrive). The maps are derived from the scene code in
// content/calrunia/ (they are not hand-authored levels), so edit the scene code and use the actions to rebuild the pages.
// Paths in this config are relative to this folder. Action steps run from the bars-engine root (cwd '../../').
export default {
  title: 'Calrunia map editor',
  maps: 'maps',
  defaultMap: 'trade-deck',
  kit: 'kit.json',
  classes: {
    deck: { tag: 'deck', colour: '#c492b2', legend: 'the trade deck', note: 'The money pier, the boat and the sea (content/calrunia/deck).' },
    ship: { tag: 'ship', colour: '#8fb7d4', legend: 'the living ship', note: 'The chamber, round door and island (content/calrunia/arrive).' },
    edge: { tag: 'edge', colour: '#e9dccb', legend: 'door or way', note: 'A way between two places.' },
  },
  palette: {
    groups: [
      { title: 'Trade deck', match: /^calrunia:(pier|boat|return_boat|studio_boat|crate|spirit|lectern|bell|tidepost)/ },
      { title: 'Living ship', match: /^calrunia:(chamber|door|island|den|bud|garden|chamber_room)/ },
    ],
  },
  actions: {
    'build-deck': {
      label: 'Build the deck page',
      title: 'write public/calrunia/deck/index.html from content/calrunia/deck',
      cwd: '../../',
      steps: [{ label: 'scripts/build-calrunia-deck.mjs', node: ['scripts/build-calrunia-deck.mjs'] }],
      doneText: 'public/calrunia/deck/index.html is rebuilt.',
    },
    'build-arrive': {
      label: 'Build the living ship page',
      title: 'write public/calrunia/arrive/index.html from content/calrunia/arrive',
      cwd: '../../',
      steps: [{ label: 'scripts/build-calrunia-arrive.mjs', node: ['scripts/build-calrunia-arrive.mjs'] }],
      doneText: 'public/calrunia/arrive/index.html is rebuilt.',
    },
  },
  help: [['derived maps', 'The maps document the scene code; edit content/calrunia/*, then run Build the deck page or Build the living ship page.']],
};
