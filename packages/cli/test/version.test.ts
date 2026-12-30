import { expect, it, vi } from 'vitest'
import pkg from '../package.json' with { type: 'json' }
import { runCli } from '../src/index'

it('reports the CLI package version', async () => {
  const info = vi.spyOn(console, 'info').mockImplementation(() => {})
  try {
    await runCli(['node', 'flash-share', '--version'])
    expect(info).toHaveBeenCalledWith(expect.stringContaining(`flash-share/${pkg.version} `))
  }
  finally {
    info.mockRestore()
  }
})
