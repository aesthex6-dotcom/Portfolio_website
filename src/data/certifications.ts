/**
 * ─────────────────────────────────────────────────────────────
 *  CERTIFICATIONS — premium cards. Only real credentials go here.
 *  One real credential to start; append more as they are earned.
 * ─────────────────────────────────────────────────────────────
 */
import type { Certification } from '@/types'
import supervisedMlCertificate from '@/assets/certificates/supervised-ml-certificate.webp'
import supervisedMlCertificateAvif from '@/assets/certificates/supervised-ml-certificate.avif'

export const certifications: Certification[] = [
  {
    title: 'Supervised Machine Learning: Regression and Classification',
    issuer: 'DeepLearning.AI · Stanford Online',
    year: '2026',
    credentialUrl: 'https://coursera.org/verify/6S1TF4FHECJ4',
    description:
      'An online course authorized by DeepLearning.AI and Stanford Online, offered through Coursera. Completed December 11, 2026.',
    descriptionKey: 'certifications.supervisedMlDescription',
    image: supervisedMlCertificate,
    imageAvif: supervisedMlCertificateAvif,
    imageAltKey: 'certifications.supervisedMlImageAlt',
    dateKey: 'certifications.supervisedMlCompletedDate',
  },
]
