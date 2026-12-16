## concept

let's make a marble game.

it's 60fps 1920x1920. it's 3d. it's invoked from a webpage.

it integrates with youtube api to get video, comment, and user data.

the marble game consists of a chute that travel along a swirly wavy path. the start of the line is at a higher elevation than the end of the line. at no point does the chute's path go uphill-- it's always downhill. it's a 5% to 45% grade in the path. there are swirls in the path.

the chute appearance should be a halfpipe-- a pipe with an open top.

the marbles use a physics simulation to flow down the chute. marbles are free to fall out of the chute if the physics allow it.

the chute path placement should be randomized, constrainted according to the above rules.

the output is html, with a 3d simulation using three.js.

every player found from the --players spec gets assigned a marble. one marble per player. deduplicate the players. the first player to reach the bottom of the chute, the finish line, wins the match.

## scenes/phases to each game.

* configuration, where the user enters the youtube api key into a form. the api key is saved to localStorage.
* player configuration, where the user enters as many URLS as they want. commenters or youtube users found in the urls are used as players for the game.
    example:
      * https://www.youtube.com/watch?v=D9KzXuDskR4
      * https://www.youtube.com/watch?v=CV1FoEy_vAE
      * https://www.youtube.com/@greenman2741
    the data we get for each player is
      * username
      * avatar image
      * comment text (optional, used only if present)
* player lineup, where a list of all players with their marbles is shown.
* pre-race phase, starting with a, "ready? go!" text and an orbiting camera sees all players frozen on the starting line
* race
* scoring (begins once first place wins. waits for 5 uninterrupted seconds of silence when no player has finished,) in other words, a player finishing the finish line resets the timer to 0.
* leaderboard


## policies
* Agents do not edit README.md. they can only read it, but must not write.
* Use bun and bunx instead of node and npx.
* Use sqlite. 
* the data in the db is precious. Always make backups of the sqlite before doing anything potentially destructive.
* the app must be a single process. 
* to start our app, we use `bun run start` in prod, `bun run dev` in dev. `bun run dev` should hot-reload in response to code changes.


## example players

```
https://www.youtube.com/watch?v=D9KzXuDskR4
https://www.youtube.com/watch?v=CV1FoEy_vAE
https://www.youtube.com/@AverageMann
https://www.youtube.com/@kellygrimmo
```