// pdfjs-dist 6.5.438 announces lastChunk before rejecting the read promise on a stream failure.
// Settle the rejection first so getOperatorList() cannot silently return an incomplete page.
// This modifies only the bundled browser module. Keep the oversize-image regression test.
module.exports = function preparePdfReader(source) {
  const target = 'intentState.operatorList.lastChunk = true;'
  if (source.split(target).length !== 2)
    throw Error('Review PDF.js stream failure handling after the dependency update')
  // Hidden tabs stop painting. Use the library's frame-independent scheduler only
  // for OCR canvases, keeping display layers and annotations identical to the reader.
  const frames = 'useRequestAnimationFrame: !intentPrint,'
  if (source.split(frames).length !== 2)
    throw Error('Review PDF.js render scheduling after the dependency update')
  return (
    module.exports.compatibility +
    source
      .replace(target, 'intentState.opListReadCapability?.reject(reason);\n' + target)
      .replace(frames, 'useRequestAnimationFrame: !intentPrint && !canvas?.dataset?.medfoyScan,')
  )
}

// The legacy PDF.js distribution covers newer Map and binary APIs but
// still assumes Promise.withResolvers. Install it before either realm runs.
function installPromiseResolvers() {
  if (typeof Promise.withResolvers === 'function') return
  Object.defineProperty(Promise, 'withResolvers', {
    configurable: true,
    writable: true,
    value: function withResolvers() {
      let resolve, reject
      const promise = new this((yes, no) => {
        resolve = yes
        reject = no
      })
      return { promise, resolve, reject }
    },
  })
}
module.exports.compatibility = '(' + installPromiseResolvers.toString() + ')();\n'
