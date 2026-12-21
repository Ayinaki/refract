# Client compatibility on Calcite 26.4.1

Each row represents one Java protocol. Releases sharing a protocol are listed together. The tests use bots, one release per protocol, and not Minecraft itself. Protocol 779 is native.

Join requires reaching the world and receiving chunks. Play requires all 18 stages and a clean disconnect. Both use offline mode. Online login uses a local test session service. A bot can miss what the game itself would draw wrong or refuse. Mojang's own client is run for [selected releases](dev/REAL_CLIENTS.md).

A dash means the route is unavailable. An open circle means the test is still pending. Development builds use [connection heaps](https://github.com/ellipog/calcite/pull/1329) and [legacy login](https://github.com/ellipog/calcite/pull/1350). Earlier runs used a dedicated plugin folder. The [current install](../plugin/README.md) uses `plugins/` directly. See [test coverage and known limits](dev/CALCITE_LIMITS.md).

| Client releases | Protocol | Join | Play | Online login |
|---|---:|:---:|:---:|:---:|
| 26.4.1 | 779 | ✅ | ✅ | ✅ |
| 26.4 | 778 | ✅ | ✅ | ✅ |
| 26.3 | 777 | ✅ | ✅ | ✅ |
| 26.2 | 776 | ✅ | ✅ | ✅ |
| 26.1–26.1.2 | 775 | ✅ | ✅ | ✅ |
| 1.21.11 | 774 | ✅ | ✅ | ✅ |
| 1.21.9–1.21.10 | 773 | ✅ | ✅ | ✅ |
| 1.21.7–1.21.8 | 772 | ✅ | ✅ | ✅ |
| 1.21.6 | 771 | ✅ | ✅ | ✅ |
| 1.21.5 | 770 | ✅ | ✅ | ✅ |
| 1.21.4 | 769 | ✅ | ✅ | ✅ |
| 1.21.2–1.21.3 | 768 | ✅ | ✅ | ✅ |
| 1.21–1.21.1 | 767 | ✅ | ✅ | ✅ |
| 1.20.5–1.20.6 | 766 | ✅ | ✅ | ✅ |
| 1.20.3–1.20.4 | 765 | ✅ | ✅ | ✅ |
| 1.20.2 | 764 | ✅ | ✅ | ✅ |
| 1.20–1.20.1 | 763 | ✅ | ✅ | ✅ |
| 1.19.4 | 762 | ✅ | ✅ | ✅ |
| 1.19.3 | 761 | ✅ | ✅ | ✅ |
| 1.19.1–1.19.2 | 760 | ✅ | ✅ | ✅ |
| 1.19 | 759 | ✅ | ✅ | ✅ |
| 1.18.2 | 758 | ✅ | ✅ | ✅ |
| 1.18–1.18.1 | 757 | ✅ | ✅ | ✅ |
| 1.17.1 | 756 | ✅ | ✅ | ✅ |
| 1.17 | 755 | ✅ | ✅ | ✅ |
| 1.16.4–1.16.5 | 754 | ✅ | ✅ | ✅ |
| 1.16.3 | 753 | ✅ | ✅ | ✅ |
| 1.16.2 | 751 | ✅ | ✅ | ✅ |
| 1.16.1 | 736 | ✅ | ✅ | ✅ |
| 1.16 | 735 | ✅ | ✅ | ✅ |
| 1.15.2 | 578 | ✅ | ✅ | ✅ |
| 1.15.1 | 575 | ✅ | ✅ | ✅ |
| 1.15 | 573 | ✅ | ✅ | ✅ |
| 1.14.4 | 498 | ✅ | ✅ | ✅ |
| 1.14.3 | 490 | ✅ | ✅ | ✅ |
| 1.14.2 | 485 | ✅ | ✅ | ✅ |
| 1.14.1 | 480 | ✅ | ✅ | ✅ |
| 1.14 | 477 | ✅ | ✅ | ✅ |
| 1.13.2 | 404 | ✅ | ✅ | ✅ |
| 1.13.1 | 401 | ✅ | ✅ | ✅ |
| 1.13 | 393 | ✅ | ✅ | ✅ |
| 1.12.2 | 340 | ✅ | ✅ | ✅ |
| 1.12.1 | 338 | ✅ | ✅ | ✅ |
| 1.12 | 335 | ✅ | ✅ | ✅ |
| 1.11.1–1.11.2 | 316 | ✅ | ✅ | ✅ |
| 1.11 | 315 | ✅ | ✅ | ✅ |
| 1.10–1.10.2 | 210 | ✅ | ✅ | ✅ |
| 1.9.3–1.9.4 | 110 | ✅ | ✅ | ✅ |
| 1.9.2 | 109 | ✅ | ✅ | ✅ |
| 1.9.1 | 108 | ✅ | ✅ | ✅ |
| 1.9 | 107 | ✅ | ✅ | ✅ |
| 1.8–1.8.9 | 47 | ✅ | ✅ | ✅ |
