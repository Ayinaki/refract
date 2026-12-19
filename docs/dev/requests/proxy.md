# Requests from the proxy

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
