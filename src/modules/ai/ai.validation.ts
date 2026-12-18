import { z } from 'zod';

export const harvestAssistantSchema = z.object({
  message: z.string().trim().min(2, 'Please enter a short question (at least 2 characters).').max(500, 'Please keep your question within 500 characters.'),
}).strict();

export type HarvestAssistantInput = z.infer<typeof harvestAssistantSchema>;
