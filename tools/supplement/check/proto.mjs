// Loads a version's protocol.json into minecraft-protocol's own compiled protodef codecs, the
// way minecraft-protocol's createProtocol does for the versions minecraft-data has. The packages
// come from a local install outside the repository (see README.md), found through
// SUPPLEMENT_NODE_MODULES or <SUPPLEMENT_CACHE>/node/node_modules.

import path from 'node:path'
import { createRequire } from 'node:module'
import { cacheDir, readJson, versionDataDir } from '../lib/common.mjs'

const modules = process.env.SUPPLEMENT_NODE_MODULES ?? path.join(cacheDir(), 'node', 'node_modules')
export const require = createRequire(path.join(modules, 'noop.js'))

const cache = new Map()

/** minecraft-protocol's compiled protocol for one state and direction of a version. */
export function compiled (version, state, direction) {
  const key = `${version};${state};${direction}`
  if (cache.has(key)) return cache.get(key)
  const { ProtoDefCompiler } = require('protodef').Compiler
  const nbt = require('prismarine-nbt')
  const protocol = readJson(path.join(versionDataDir(version), 'protocol.json'))
  const compiler = new ProtoDefCompiler()
  compiler.addTypes(require('minecraft-protocol/src/datatypes/compiler-minecraft'))
  compiler.addProtocol(protocol, [state, direction])
  nbt.addTypesToCompiler('big', compiler)
  const proto = compiler.compileProtoDefSync()
  cache.set(key, proto)
  return proto
}

/** minecraft-protocol's packet parser (the deserializer createDeserializer makes) for a version. */
export function parser (version, state, direction) {
  const { FullPacketParser } = require('protodef')
  return new FullPacketParser(compiled(version, state, direction), 'packet', true)
}

/** A serializer for packets going `direction`, for the capture client's own packets. */
export function serializer (version, state, direction) {
  const { Serializer } = require('protodef')
  return new Serializer(compiled(version, state, direction), 'packet')
}
