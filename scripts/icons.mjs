// Draws the app icon from its vector source: four rising bars, lime on graphite.
import sharp from 'sharp'
import { mkdirSync, writeFileSync } from 'node:fs'
const bars = [[113, 324], [207, 254], [300, 184], [394, 113]].map(([x, y]) => `<rect x="${x}" y="${y + 20}" width="56" height="${431 - y}" rx="9"/>`).join('')
const svg = (scale = 1) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 584 584"><rect width="584" height="584" fill="#111211"/><g fill="#C0EC68" transform="translate(292 292) scale(${scale}) translate(-281.5 -292)">${bars}</g></svg>`
mkdirSync('public/icons', { recursive: true })
writeFileSync('public/icons/icon.svg', svg(1.1))
const png = (size, file, scale) => sharp(Buffer.from(svg(scale)), { density: 300 }).resize(size, size).flatten({ background: '#111211' }).png().toFile(file)
await Promise.all([png(192, 'public/icons/icon-192.png', 1.1), png(512, 'public/icons/icon-512.png', 1.1), png(512, 'public/icons/maskable-512.png', 0.9), png(180, 'public/icons/apple-touch-icon.png', 1.1), png(1024, 'public/icons/icon-1024.png', 1.1)])
