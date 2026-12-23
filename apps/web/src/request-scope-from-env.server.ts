import { S3ImageStore } from '@venuta/adapters/images'
import { LocalMailer } from '@venuta/adapters/mail'
import { StripePayments } from '@venuta/adapters/payments'
import {
  type ImageStore,
  type ImageUrl,
  imageUrls,
  MailError,
  type Mailer,
  notConfiguredPayments,
  sendToEachLimited,
} from '@venuta/core'
import { env } from '#/env'
import { createRequestScope, type RequestScope } from './request-scope.server'

/** A request scope configured from the server environment. */
export function requestScopeFromEnv(): RequestScope {
  return createRequestScope({
    databaseUrl: env.DATABASE_URL,
    mailer: createMailer(env.MAILPIT_URL),
    ...createImages(),
    payments: env.STRIPE_SECRET_KEY
      ? new StripePayments(env.STRIPE_SECRET_KEY)
      : notConfiguredPayments,
    baseUrl: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
  })
}

function createImages(): { imageStore: ImageStore; imageUrl: ImageUrl } {
  const {
    S3_ENDPOINT: endpoint,
    S3_REGION: region,
    S3_BUCKET: bucket,
    S3_ACCESS_KEY_ID: accessKeyId,
    S3_SECRET_ACCESS_KEY: secretAccessKey,
    IMAGE_BASE_URL: baseUrl,
  } = env
  if (endpoint && region && bucket && accessKeyId && secretAccessKey && baseUrl) {
    return {
      imageStore: new S3ImageStore({ endpoint, region, bucket, accessKeyId, secretAccessKey }),
      imageUrl: imageUrls({ baseUrl, transformations: env.IMAGE_TRANSFORMATIONS }),
    }
  }
  const unconfigured = (): never => {
    throw new Error('No image store configured: set the S3_* variables and IMAGE_BASE_URL')
  }
  return {
    imageStore: {
      put: async () => unconfigured(),
      copy: async () => unconfigured(),
      delete: async () => unconfigured(),
    },
    imageUrl: unconfigured,
  }
}

function createMailer(mailpitUrl: string | undefined): Mailer {
  if (mailpitUrl) return new LocalMailer({ baseUrl: mailpitUrl })
  const unconfigured = async (): Promise<never> => {
    throw new MailError({ cause: 'unconfigured' })
  }
  return {
    send: unconfigured,
    sendToEach: (message, recipients) => sendToEachLimited(unconfigured, message, recipients, 1),
  }
}
