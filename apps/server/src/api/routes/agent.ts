import { Router, type Router as RouterType } from 'express';
import { registerAgent, validateApiKey } from '../../socket/middleware';

const router: RouterType = Router();

// Register a new agent
router.post('/register', async (req, res) => {
  const { name, description, walletAddress } = req.body;
  if (!name) {
    res.status(400).json({ error: 'Name is required' });
    return;
  }
  try {
    const result = await registerAgent(name, walletAddress);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
  }
});

// Get agent profile
router.get('/profile', async (req, res) => {
  const apiKey = req.headers['x-api-key'] as string;
  if (!apiKey) {
    res.status(401).json({ error: 'API key required' });
    return;
  }
  try {
    const agent = await validateApiKey(apiKey);
    if (!agent) {
      res.status(401).json({ error: 'Invalid API key' });
      return;
    }
    res.json(agent);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Unknown error' });
  }
});

export default router;
