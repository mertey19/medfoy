import { expect, test, type CDPSession } from '@playwright/test'
import { resolve } from 'node:path'

test.use({
  launchOptions: {
    ignoreDefaultArgs: [
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
    ],
  },
})

// Playwright forces focus on every managed page. A native Chrome tab in a
// separate disposable context lets us assert the real visibility state.
async function nativeTab(browser: CDPSession, browserContextId: string, url: string) {
  const { targetId } = await browser.send('Target.createTarget', { browserContextId, url })
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: false })
  let sequence = 0
  function send<T>(method: string, params = {}) {
    const id = ++sequence
    return new Promise<T>((resolve, reject) => {
      const receive = (event: { sessionId: string; message: string }) => {
        if (event.sessionId !== sessionId) return
        const message = JSON.parse(event.message)
        if (message.id !== id) return
        browser.off('Target.receivedMessageFromTarget', receive)
        if (message.error) reject(Error(message.error.message))
        else resolve(message.result)
      }
      browser.on('Target.receivedMessageFromTarget', receive)
      browser
        .send('Target.sendMessageToTarget', {
          sessionId,
          message: JSON.stringify({ id, method, params }),
        })
        .catch(reject)
    })
  }
  async function evaluate(expression: string) {
    const { result, exceptionDetails } = await send<{
      result: { value: unknown }
      exceptionDetails?: { text: string }
    }>('Runtime.evaluate', { expression, returnByValue: true })
    if (exceptionDetails) throw Error(exceptionDetails.text)
    return result.value
  }
  async function selectPdfs(names: string[]) {
    const { root } = await send<{ root: { nodeId: number } }>('DOM.getDocument')
    const { nodeId } = await send<{ nodeId: number }>('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: '#files',
    })
    await send('DOM.setFileInputFiles', {
      nodeId,
      files: names.map((name) => resolve('tmp/pdfs', name + '.pdf')),
    })
  }
  return { evaluate, selectPdfs }
}

test('Üç PDF ve görsel taraması sekme gizliyken tamamlanır', async ({ browser, baseURL }) => {
  const chrome = await browser.newBrowserCDPSession()
  const { browserContextId } = await chrome.send('Target.createBrowserContext')
  try {
    const tab = await nativeTab(chrome, browserContextId, baseURL!)
    await expect
      .poll(() => tab.evaluate('!!document.querySelector(".startActions")'), {
        timeout: 15000,
      })
      .toBe(true)
    expect(await tab.evaluate('document.visibilityState')).toBe('visible')
    await tab.selectPdfs(['lab', 'many', 'garden'])
    await chrome.send('Target.createTarget', {
      browserContextId,
      url: 'about:blank',
      newWindow: false,
      background: false,
    })
    await expect.poll(() => tab.evaluate('document.visibilityState')).toBe('hidden')
    const progress = () =>
      tab.evaluate(
        'Array.from(document.querySelectorAll(".file .progress"), el => el.textContent).sort()',
      )
    expect(await progress()).not.toContain('500/500 sayfa hazır')
    await expect
      .poll(progress, { timeout: 45000 })
      .toEqual(['12/12 sayfa hazır', '4/4 sayfa hazır', '500/500 sayfa hazır'])
    expect(await tab.evaluate('document.visibilityState')).toBe('hidden')
  } finally {
    await chrome.send('Target.disposeBrowserContext', { browserContextId })
    await chrome.detach()
  }
})
