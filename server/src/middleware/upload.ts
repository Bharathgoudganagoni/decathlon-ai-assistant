import multer from 'multer';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

const MAX_BYTES = env.MAX_UPLOAD_FILE_SIZE_MB * 1024 * 1024;

export const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_BYTES,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    const allowedMime = file.mimetype === 'application/pdf';
    const allowedExt = file.originalname.toLowerCase().endsWith('.pdf');
    if (!allowedMime && !allowedExt) {
      return cb(new AppError('Only PDF files (.pdf) are allowed', 400, 'INVALID_FILE_TYPE'));
    }
    cb(null, true);
  }
});

export const priceListUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_BYTES,
    files: 1
  },
  fileFilter: (_req, file, cb) => {
    const name = file.originalname.toLowerCase();
    const validExt = name.endsWith('.csv') || name.endsWith('.json') || name.endsWith('.txt');
    const validMime = [
      'text/csv',
      'application/csv',
      'application/vnd.ms-excel',
      'application/json',
      'text/plain'
    ].includes(file.mimetype);

    if (!validExt && !validMime) {
      return cb(
        new AppError('Only CSV or JSON price list files are supported', 400, 'INVALID_FILE_TYPE')
      );
    }
    cb(null, true);
  }
});

export function assertPdfMagicBytes(buffer: Buffer): void {
  if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new AppError('Invalid PDF file content (missing %PDF- signature)', 400, 'INVALID_PDF');
  }
}
