// Settings you can change.
window.GAME_CONFIG = {
  target: 10,        // cards needed to win
  startTokens: 3,    // tokens each team starts with
  maxTokens: 5,      // the most tokens a team can hold
  buyCost: 3,        // tokens to buy a card
  challengeCost: 1,  // tokens to challenge
  // Leave null to use the free public PeerJS server that connects the phones.
  // To use your own: { host: 'example.com', port: 443, path: '/', secure: true }
  peerServer: null
};
