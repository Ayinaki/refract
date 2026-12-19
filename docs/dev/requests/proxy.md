# Requests from the proxy

## For the engine: equal protocols without packet tables

`Translator.new(atlas, p, p, mode)` fails for a protocol the engine has no packet names for:
today 485 and 776 to 779, so a 779 client on Calcite 26.4.1 gets no translator. The proxy works
around it in `proxy/bridge.calx`: when the client's protocol is the server's it doesn't use the
engine at all and passes every packet on as it came. It follows the client's state from two
packets itself (`finish_configuration` and `configuration_acknowledged`, IDs from
`proxy/ids.calx`), so a kick goes out in the state the client reads in.

Wanted, either of:

- `Translator.new` accepts `client == server` for any protocol as an identity translator, with
  `client_state` following the state through the same trigger names, without packet names: the
  handshake's next state and the four trigger packets' IDs would be all it needs; or
- packet tables for 776 to 779 (already requested by tools/datagen for `tools/supplement`).

Once either lands, `bridge.calx` can drop its own passthrough, and the packet IDs the proxy
carries for 778 and 779 (`FALLBACK` in `proxy/ids.calx`) can go.

## For tools/supplement: 776 to 779 block every translated login

No chain reaches 779 until 776 to 779 have packet names, so every client but a 779 one is
refused at login with "Refract can't carry protocol N to the server's protocol 779 yet: there
are no packet names for protocol 776 (26.2)". The harness's `e2e` with a 1.21.4 bot shows exactly
that today. Nothing in the proxy needs to change when the data lands: the bridge then builds a
translator and status reports the client's own protocol.

## For the harness: an online-mode client

Online mode (RSA era 764 to 775, X25519 era 778 and 779) is unit-tested only. The RSA server
hash is checked against the well-known examples, and the 26.4 IVs and base32hex against Python
(a Java `Random` written from the JDK spec). The 26.4 key derivation is adapted from Calcite and
checked only for both sides agreeing with each other. No client has logged in through the proxy
in online mode. That needs a client with a Mojang
account, or a test session server (`proxy.session-server` points anywhere) and a scripted client
that does the client side of either exchange.

## For the roadmap owner

The proxy is in `proxy/`. What is done, how it was checked and what is not done is in
`proxy/README.md`.
