// pdfjs-dist 6.5.438 announces lastChunk before rejecting the read promise on a stream failure.
// Settle the rejection first so getOperatorList() cannot silently return an incomplete page.
// This modifies only the bundled browser module. Keep the oversize-image regression test.
module.exports = function fixOperatorListFailure(source) {
  const target = 'intentState.operatorList.lastChunk = true;'
  if (source.split(target).length !== 2)
    throw Error('Review PDF.js stream failure handling after the dependency update')
  return source.replace(target, 'intentState.opListReadCapability?.reject(reason);\n' + target)
}
