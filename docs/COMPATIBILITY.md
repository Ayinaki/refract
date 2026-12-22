# Which versions can join a Calcite 26.4.1 server with Refract

Releases in one row speak the same protocol. 26.4.1 is the server's own version and needs no translation.

**Join**, **Play** and **Online login** are played by bots: programs that speak a version's protocol, compared with the server at every step.

- **Join**: the bot reaches the world and gets its chunks.
- **Play**: it goes through 18 stages of ordinary play, such as moving, chat, blocks, chests, mobs, death and the Nether, and leaves cleanly.
- **Online login**: it logs in with an account, at a login service of our own and not Mojang's.

**Mojang's own client** is the game itself. The release named there played a whole visit on a server with nothing set up: it took the texture pack if its version gets one, dug and placed newer blocks, opened a chest, crafted, hit a mob, died, went through a portal, left and joined again, with no error in its log. ○ means that no release has passed the visit yet, or that nobody has tried. *Failed* means that a step of it went wrong, not that the version can't join: on 1.19 to 1.19.3 it is one block, leaf litter, that can't be clicked. [What a player sees](../plugin/README.md#what-your-players-see) and [what doesn't work yet](../plugin/README.md#what-doesnt-work-yet) are in the guide.

| Client releases | Protocol | Join | Play | Online login | Mojang's own client |
|---|---:|:---:|:---:|:---:|:---:|
| 26.4.1 | 779 | ✅ | ✅ | ✅ | ✅ 26.4.1 |
| 26.4 | 778 | ✅ | ✅ | ✅ | ✅ 26.4 |
| 26.3 | 777 | ✅ | ✅ | ✅ | ✅ 26.3 |
| 26.2 | 776 | ✅ | ✅ | ✅ | ✅ 26.2 |
| 26.1–26.1.2 | 775 | ✅ | ✅ | ✅ | ✅ 26.1.2 |
| 1.21.11 | 774 | ✅ | ✅ | ✅ | ✅ 1.21.11 |
| 1.21.9–1.21.10 | 773 | ✅ | ✅ | ✅ | ✅ 1.21.10 |
| 1.21.7–1.21.8 | 772 | ✅ | ✅ | ✅ | ✅ 1.21.8 |
| 1.21.6 | 771 | ✅ | ✅ | ✅ | ✅ 1.21.6 |
| 1.21.5 | 770 | ✅ | ✅ | ✅ | ✅ 1.21.5 |
| 1.21.4 | 769 | ✅ | ✅ | ✅ | ✅ 1.21.4 |
| 1.21.2–1.21.3 | 768 | ✅ | ✅ | ✅ | ✅ 1.21.3 |
| 1.21–1.21.1 | 767 | ✅ | ✅ | ✅ | ✅ 1.21.1 |
| 1.20.5–1.20.6 | 766 | ✅ | ✅ | ✅ | ✅ 1.20.6 |
| 1.20.3–1.20.4 | 765 | ✅ | ✅ | ✅ | ✅ 1.20.4 |
| 1.20.2 | 764 | ✅ | ✅ | ✅ | ✅ 1.20.2 |
| 1.20–1.20.1 | 763 | ✅ | ✅ | ✅ | ✅ 1.20.1 |
| 1.19.4 | 762 | ✅ | ✅ | ✅ | ✅ 1.19.4 |
| 1.19.3 | 761 | ✅ | ✅ | ✅ | Failed |
| 1.19.1–1.19.2 | 760 | ✅ | ✅ | ✅ | Failed |
| 1.19 | 759 | ✅ | ✅ | ✅ | Failed |
| 1.18.2 | 758 | ✅ | ✅ | ✅ | ✅ 1.18.2 |
| 1.18–1.18.1 | 757 | ✅ | ✅ | ✅ | ✅ 1.18.1 |
| 1.17.1 | 756 | ✅ | ✅ | ✅ | ✅ 1.17.1 |
| 1.17 | 755 | ✅ | ✅ | ✅ | ✅ 1.17 |
| 1.16.4–1.16.5 | 754 | ✅ | ✅ | ✅ | ✅ 1.16.5 |
| 1.16.3 | 753 | ✅ | ✅ | ✅ | ✅ 1.16.3 |
| 1.16.2 | 751 | ✅ | ✅ | ✅ | ✅ 1.16.2 |
| 1.16.1 | 736 | ✅ | ✅ | ✅ | ✅ 1.16.1 |
| 1.16 | 735 | ✅ | ✅ | ✅ | ✅ 1.16 |
| 1.15.2 | 578 | ✅ | ✅ | ✅ | ✅ 1.15.2 |
| 1.15.1 | 575 | ✅ | ✅ | ✅ | ✅ 1.15.1 |
| 1.15 | 573 | ✅ | ✅ | ✅ | ✅ 1.15 |
| 1.14.4 | 498 | ✅ | ✅ | ✅ | ✅ 1.14.4 |
| 1.14.3 | 490 | ✅ | ✅ | ✅ | ✅ 1.14.3 |
| 1.14.2 | 485 | ✅ | ✅ | ✅ | ✅ 1.14.2 |
| 1.14.1 | 480 | ✅ | ✅ | ✅ | ✅ 1.14.1 |
| 1.14 | 477 | ✅ | ✅ | ✅ | ✅ 1.14 |
| 1.13.2 | 404 | ✅ | ✅ | ✅ | ✅ 1.13.2 |
| 1.13.1 | 401 | ✅ | ✅ | ✅ | ✅ 1.13.1 |
| 1.13 | 393 | ✅ | ✅ | ✅ | ✅ 1.13 |
| 1.12.2 | 340 | ✅ | ✅ | ✅ | ✅ 1.12.2 |
| 1.12.1 | 338 | ✅ | ✅ | ✅ | ✅ 1.12.1 |
| 1.12 | 335 | ✅ | ✅ | ✅ | ✅ 1.12 |
| 1.11.1–1.11.2 | 316 | ✅ | ✅ | ✅ | ✅ 1.11.2 |
| 1.11 | 315 | ✅ | ✅ | ✅ | ✅ 1.11 |
| 1.10–1.10.2 | 210 | ✅ | ✅ | ✅ | ✅ 1.10.2 |
| 1.9.3–1.9.4 | 110 | ✅ | ✅ | ✅ | ✅ 1.9.4 |
| 1.9.2 | 109 | ✅ | ✅ | ✅ | ✅ 1.9.2 |
| 1.9.1 | 108 | ✅ | ✅ | ✅ | ✅ 1.9.1 |
| 1.9 | 107 | ✅ | ✅ | ✅ | ✅ 1.9 |
| 1.8–1.8.9 | 47 | ✅ | ✅ | ✅ | ✅ 1.8.9 |
