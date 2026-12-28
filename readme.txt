SONG GAME SPECIAL EDITION
=========================

A private party game for phones. One phone hosts the room, the others join with a
4-letter code or a QR code, and the songs play in the Spotify app.


HOW TO START
------------
1. Open the game's web address on the host phone and tap "Host a game".
2. The others scan the QR code, or open the same address and type the room code.
3. Each team writes its name. Put the teams in the order you are sitting in.
4. Choose the music phone (see below).
5. Choose the music sets (see below).
6. Tap "Start the game". Every team gets 1 card and 3 tokens.

Several teams can share one phone. The game then says who to pass it to.


THE MUSIC PHONE
---------------
Spotify songs open in the Spotify app on one phone, the music phone. That phone needs
Spotify installed and signed in.

Tap "Play in Spotify" and turn the phone face down before the 3 seconds are over.
The song's title shows on that phone, so nobody should look at it until the reveal.

Many phones also show the title or the album cover at the top of the screen, even after
you leave Spotify. So the music phone should stay face down until the reveal:
- Best: use a spare phone, tablet or laptop. Open the game on it, join the room without
  adding a team, and tap "Play the music on this phone".
- No spare one: the owner's team plays on somebody else's phone. On that phone, tap
  "Play for (team) on this phone". Turn the music phone up only to start the next song.

If you still want to look at the music phone while a song plays:
- Samsung: open Settings, search for "Live notifications", turn off "Media player".
- Other Android phones: in the browser menu tap "Add to Home screen" and open the game
  from there. It then covers the top bar.
- iPhone: swipe from right to left across the black island at the top. It comes back
  after a few minutes.

If Spotify opens but stays silent, press play in Spotify without reading the title out.
If nothing opens, use the link "Open the song directly" under the button.


A TURN
------
1. The team whose turn it is listens and taps a spot in its timeline.
   It can also write the artist, title and exact year.
2. The other teams choose "No challenge", or pay 1 token to choose another spot.
3. The team whose turn it is, or the host, taps "Reveal the song".
4. The game gives the card and tokens to the right team.

Who gets the card:
- The team placed it right: it keeps the card.
- The team was wrong and a challenger was right: the challenger gets the card.
- Several challengers chose the same spot: each writes a year. The closest year wins.
  If that is also a tie, the one who challenged first wins.
- Nobody was right: the song goes to the back of the queue.

Tokens:
- You get 1 token for 2 of 3 right (artist, title, exact year), but only if the card was
  also placed right.
- A team can hold 5 tokens at most.
- Capital letters, accents and punctuation don't matter. If the answer looks misspelled,
  the other teams vote valid or invalid. A tied vote counts as valid.
- Tokens used for challenges are gone, win or lose.
- Buying the card costs 3 tokens. It is placed for you and nobody can challenge it.

Cards from the same year can go in either order.

Winning: when a team has 10 cards, the round is played to the end. If several teams have
10, only they continue, until one of them misses. If all of them miss in the same round,
they all stay in.


MUSIC SETS
----------
The host switches sets on and off in the room before the game starts. "Only 2000 and
newer" can be combined with any set. The phone remembers your choice.

The game comes with four sets: Latin, USA, World hits and Los 70 Perú. To make a new set, write its
name in square brackets on its own line and put its songs below it:

    [Balkan]
    1999 | Artist | Title | Spotify link

The new set then shows up in the room by itself. A song can be in several sets: repeat its
line under each heading. The game still plays it only once.


ADDING SONGS
------------
There are two places:
- songs.txt on GitHub is the built-in list that everybody gets. Change it there to add,
  fix or remove songs for good.
- "Song list" in the game adds songs on one phone only. Do it on the host phone. If you
  add a song that is already built in, your line replaces it.

One song per line:

    year | artist | title | Spotify link

Example:

    1976 | ABBA | Dancing Queen | https://open.spotify.com/track/0GjEhVFGZW8afUYGChu3Rr

- To get a link in Spotify: open the song's menu, tap Share, then Copy link.
- Use the year that version first came out. A cover or remix gets its own year.
- "Open a .txt or .csv file" adds songs from a file and keeps the ones you have. It also
  reads playlists saved with Exportify (exportify.app). Check those years, because
  Spotify gives the year of the album, which can be a later collection.
- "Save as .txt" makes a copy of the songs you added. To give them to everybody, paste them
  into songs.txt on GitHub.
- You can also use music files stored on the host phone. They play inside the game, so
  the title stays hidden and no Spotify is needed.
- Plan at least 12 songs per team.


HOST MENU
---------
Undo last move, skip a song, end the game, or play for a team whose phone has died.


IF SOMETHING GOES WRONG
-----------------------
- Someone can't join: check the host phone's screen is on and put both on the same Wi-Fi.
- A phone lost the connection: it reconnects by itself, or reload the page.
- The host page closed: open it again and tap "Continue it". The game is saved.
- Music files must be chosen again after the host page is reloaded.


HOW IT WORKS
------------
index.html   the page
style.css    how it looks
config.js    settings: cards to win, tokens, costs
engine.js    the rules: placing, challenges, votes, tokens, winning, reading song lists
music.js     finds and plays a song, and reads details from music files
net.js       connects the phones to the host
app.js       the screens and buttons
manifest.json and the two icons    let the game be added to the home screen
songs.txt    the built-in songs, sorted into music sets
vendor/      two free libraries: PeerJS (connection) and qrcode-generator (QR code)
fonts/       the two typefaces, Bowlby One and Rubik

The host phone runs the whole game. The other phones only send their moves and get back
what they may see. The hidden song is sent to nobody except the music phone, which gets
the Spotify link. PeerJS's free public server helps the phones find each other, and after
that they talk directly.
