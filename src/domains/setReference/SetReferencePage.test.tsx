// @vitest-environment jsdom
import { MantineProvider } from '@mantine/core'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import SetReferencePage from './SetReferencePage'

it('keeps the loading announcement inside the status region in the parsed static page', () => {
  const html = renderToStaticMarkup(
    <MantineProvider>
      <SetReferencePage />
    </MantineProvider>
  )
  const page = new DOMParser().parseFromString(html, 'text/html')
  expect(page.querySelector('[role="status"]')?.textContent).toBe('Loading set bonuses…')
})
