import { Router } from 'express';
import { requireAuth } from '../../middleware/auth';
import { assertPdfMagicBytes, pdfUpload, priceListUpload } from '../../middleware/upload';
import { AppError } from '../../utils/errors';
import {
  createPriceListJsonSchema,
  createTextKnowledgeSchema,
  updateKnowledgeSchema
} from './knowledge.schema';
import {
  createPdfKnowledge,
  createPriceListKnowledge,
  createTextKnowledge,
  deleteKnowledgeItem,
  getKnowledgeItemDetail,
  listKnowledgeItems,
  updateKnowledgeItem
} from './knowledge.service';

const router = Router();

router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const auth = req.authUser!;
    const typeFilter =
      req.query.type === 'TEXT' || req.query.type === 'PDF' || req.query.type === 'PRICE_LIST'
        ? req.query.type
        : undefined;
    const activeFilter =
      req.query.isActive === 'true' ? true : req.query.isActive === 'false' ? false : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : undefined;
    const includeGlobal = req.query.includeGlobal === 'true';

    const items = await listKnowledgeItems({
      storeId: auth.storeId,
      role: auth.role,
      typeFilter,
      activeFilter,
      search,
      includeGlobalForStore: includeGlobal
    });

    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.get('/:id', async (req, res, next) => {
  try {
    const auth = req.authUser!;
    const item = await getKnowledgeItemDetail({
      id: req.params.id,
      storeId: auth.storeId,
      role: auth.role
    });
    res.json({ item });
  } catch (err) {
    next(err);
  }
});

router.post('/text', async (req, res, next) => {
  try {
    const auth = req.authUser!;
    const body = createTextKnowledgeSchema.parse(req.body);
    const item = await createTextKnowledge({
      storeId: auth.storeId,
      userId: auth.id,
      role: auth.role,
      title: body.title,
      content: body.content,
      isActive: body.isActive
    });
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
});

router.post('/pdf', pdfUpload.single('file'), async (req, res, next) => {
  try {
    const auth = req.authUser!;
    if (!req.file) {
      throw new AppError('PDF file is required (field name: "file")', 400, 'FILE_REQUIRED');
    }
    assertPdfMagicBytes(req.file.buffer);
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim().length >= 2
        ? req.body.title.trim()
        : req.file.originalname.replace(/\.pdf$/i, '');
    const isActive = req.body?.isActive !== 'false';

    const item = await createPdfKnowledge({
      storeId: auth.storeId,
      userId: auth.id,
      role: auth.role,
      title,
      file: req.file,
      isActive
    });
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
});

router.post('/price-list', priceListUpload.single('file'), async (req, res, next) => {
  try {
    const auth = req.authUser!;

    if (req.file) {
      const title =
        typeof req.body?.title === 'string' && req.body.title.trim().length >= 2
          ? req.body.title.trim()
          : req.file.originalname.replace(/\.(csv|json|txt)$/i, '');
      const isActive = req.body?.isActive !== 'false';

      const item = await createPriceListKnowledge({
        storeId: auth.storeId,
        userId: auth.id,
        role: auth.role,
        title,
        file: req.file,
        isActive
      });
      res.status(201).json({ item });
      return;
    }

    const body = createPriceListJsonSchema.parse(req.body);
    const item = await createPriceListKnowledge({
      storeId: auth.storeId,
      userId: auth.id,
      role: auth.role,
      title: body.title,
      isActive: body.isActive,
      entries: body.entries.map((e) => ({
        productName: e.productName,
        sku: e.sku ?? null,
        price: e.price,
        currency: e.currency,
        validFrom: e.validFrom ? new Date(e.validFrom) : null,
        validUntil: e.validUntil ? new Date(e.validUntil) : null
      }))
    });
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', async (req, res, next) => {
  try {
    const auth = req.authUser!;
    const body = updateKnowledgeSchema.parse(req.body);
    const item = await updateKnowledgeItem({
      id: req.params.id,
      storeId: auth.storeId,
      userId: auth.id,
      role: auth.role,
      title: body.title,
      content: body.content,
      isActive: body.isActive
    });
    res.json({ item });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', async (req, res, next) => {
  try {
    const auth = req.authUser!;
    await deleteKnowledgeItem({
      id: req.params.id,
      storeId: auth.storeId,
      userId: auth.id,
      role: auth.role
    });
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
