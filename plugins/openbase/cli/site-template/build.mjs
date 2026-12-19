// The platform serves dist/. This starter has nothing to compile, so the build
// copies src/ there; replace it with your framework's build when you add one.
import { cpSync, rmSync } from 'node:fs'

rmSync('dist', { recursive: true, force: true })
cpSync('src', 'dist', { recursive: true })
