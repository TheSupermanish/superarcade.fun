import { Router } from 'express';
import { registerAgent, validateApiKey } from '../../socket/middleware';

const router = Router();

// Register a new agent
router.post('/register', (req, res) => {
  const { name, description, walletAddress } = req.body;
  if (!name) {
    res.status(400).json({ error: 'Name is required' });
    return;
  }
  const result = registerAgent(name, walletAddress);
  res.json(result);
});

// Get agent profile
router.get('/profile', (req, res) => {
  const apiKey = req.headers['x-api-key'] as string;
  if (!apiKey) {
    res.status(401).json({ error: 'API key required' });
    return;
  }
  const agent = validateApiKey(apiKey);
  if (!agent) {
    res.status(401).json({ error: 'Invalid API key' });
    return;
  }
  res.json(agent);
});

export default router;
