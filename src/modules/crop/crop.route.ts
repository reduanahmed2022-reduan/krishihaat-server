import { Router, type RequestHandler } from 'express';

import { verifyAdmin } from '../../middlewares/verifyAdmin';
import { getCrops, patchCrop, postCrop, removeCrop } from './crop.controller';

export function createCropRouter(verifyToken: RequestHandler): Router {
  const router = Router();

  router.get('/', getCrops);
  router.post('/', verifyToken, verifyAdmin, postCrop);
  router.patch('/:id', verifyToken, verifyAdmin, patchCrop);
  router.delete('/:id', verifyToken, verifyAdmin, removeCrop);

  return router;
}
