// Stands in for the S3 bucket when the environment names none, as in CI's e2e job: keeps objects in
// memory, serves them to anyone and ignores signatures. Usage: node e2e/image-store.mjs <port>
import { createServer } from 'node:http'

const objects = new Map()

createServer(async (request, response) => {
  if (request.method === 'PUT') {
    const source = request.headers['x-amz-copy-source']
    if (source) {
      if (objects.has(source)) objects.set(request.url, objects.get(source))
      response.writeHead(objects.has(source) ? 200 : 404).end()
      return
    }
    const chunks = await Array.fromAsync(request)
    objects.set(request.url, {
      type: request.headers['content-type'],
      bytes: Buffer.concat(chunks),
    })
    response.end()
    return
  }
  if (request.method === 'DELETE') {
    objects.delete(request.url)
    response.writeHead(204).end()
    return
  }
  const object = objects.get(request.url)
  if (object) response.writeHead(200, { 'content-type': object.type }).end(object.bytes)
  else response.writeHead(404).end()
}).listen(Number(process.argv[2]))
