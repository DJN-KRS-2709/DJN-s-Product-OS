const path = require('path');
const fs = require('fs').promises;
const { WORKSPACE_ROOT, OPENAI_BASE_URL, safePath, scheduleCommitAndPush } = require('../lib/shared');
const { getOpenAiApiKey } = require('../lib/secrets');
const { requireAuth, sanitizeError } = require('../middleware/security');
const { rateLimiters } = require('../middleware/rateLimit');

// Excalidraw directories (computed lazily since WORKSPACE_ROOT may not be set at load time)
function getExcalidrawDir() { return path.join(WORKSPACE_ROOT, '.excalidraw'); }
function getExcalidrawLibraryFile() { return path.join(WORKSPACE_ROOT, '.excalidraw', 'library.json'); }

// Shared diagrams directory (stored in workspace for git tracking)
function getSharedDiagramsDir() {
  return WORKSPACE_ROOT
    ? path.join(WORKSPACE_ROOT, 'diagrams')
    : path.join(__dirname, '..', '.pm-os', 'diagrams');
}

// Ensure excalidraw directory exists
async function ensureExcalidrawDir() {
  try {
    await fs.mkdir(getExcalidrawDir(), { recursive: true });
  } catch (e) {
    // Directory already exists
  }
}

async function ensureSharedDiagramsDir() {
  await fs.mkdir(getSharedDiagramsDir(), { recursive: true });
}

// Helper: Get system prompt based on diagram type
function getBetDiagramPrompt(diagramType) {
  const basePrompt = `You are a clear, minimal diagram architect for product bets. Generate simple, focused Mermaid diagrams with only essential elements.

## Your Approach
1. **Extract core concept** - What's the single most important thing to understand?
2. **Identify 3-5 key elements** - No more. Show only what matters.
3. **Show main relationships** - One clear flow or hierarchy.

## Requirements
- Output ONLY valid Mermaid syntax, no markdown code blocks, no explanations
- 4-8 nodes maximum (less is more)
- Clear, concise labels (3-5 words)
- Simple relationships with minimal edge labels
- No unnecessary subgraphs or styling
- Use color sparingly for emphasis only

IMPORTANT: Favor clarity over completeness. Every element must earn its place.`;

  const typeSpecific = {
    'problem-solution': `

Create a simple flowchart showing:
- Problem (what's wrong)
- Solution (how we fix it)
- Outcome (what improves)

Use TB direction. Just 3-4 nodes. Make it instantly clear.`,

    'user-flow': `

Create a simple flowchart showing:
- User starts here
- Takes this action
- Gets this result
- Repeats or exits

Use TB or LR direction. 4-5 steps max.`,

    'architecture': `

Create a simple diagram showing:
- Main components (3-4 boxes)
- How they connect
- What data flows between them

Use LR direction. Only include essential pieces.`,

    'stakeholder-map': `

Create a simple graph showing:
- Key stakeholders (4-6 people/teams)
- Who influences whom (simple arrows)

Use LR direction. Rectangle shapes only.`,

    'timeline': `

Create a simple timeline showing:
- 3-4 main phases
- Key milestone per phase
- What must happen first

Use LR direction. Each phase one key point.`,

    'decision-tree': `

Create a simple decision tree showing:
- The main decision (diamond shape)
- 2-3 key options
- Main outcome per option

Use TB direction. Keep it short and clear.`
  };

  return basePrompt + (typeSpecific[diagramType] || typeSpecific['problem-solution']);
}

module.exports = function(app) {

  // --- Excalidraw library persistence ---

  app.get('/api/excalidraw/library', async (req, res) => {
    try {
      await ensureExcalidrawDir();
      const data = await fs.readFile(getExcalidrawLibraryFile(), 'utf-8');
      res.json(JSON.parse(data));
    } catch (e) {
      if (e.code === 'ENOENT') {
        res.json({ libraryItems: [] });
      } else {
        console.error('Error loading library:', e);
        res.status(500).json({ error: sanitizeError(e) });
      }
    }
  });

  app.post('/api/excalidraw/library', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      await ensureExcalidrawDir();
      const { libraryItems } = req.body;
      if (!Array.isArray(libraryItems)) {
        return res.status(400).json({ error: 'libraryItems must be an array' });
      }
      await fs.writeFile(getExcalidrawLibraryFile(), JSON.stringify({ libraryItems }, null, 2));
      res.json({ ok: true, count: libraryItems.length });
    } catch (e) {
      console.error('Error saving library:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // --- Excalidraw drawing CRUD ---

  app.get('/api/excalidraw/list', async (req, res) => {
    try {
      await ensureExcalidrawDir();
      const files = await fs.readdir(getExcalidrawDir());
      const drawings = files
        .filter(f => f.endsWith('.excalidraw'))
        .map(f => f.replace('.excalidraw', ''));
      res.json({ drawings });
    } catch (e) {
      res.json({ drawings: [] });
    }
  });

  app.get('/api/excalidraw/load', async (req, res) => {
    try {
      const name = req.query.name;
      if (!name) return res.status(400).json({ error: 'Name required' });

      const filePath = safePath(getExcalidrawDir(), `${name}.excalidraw`);
      const content = await fs.readFile(filePath, 'utf-8');
      res.json(JSON.parse(content));
    } catch (e) {
      res.status(e.status || 404).json({ error: 'Drawing not found' });
    }
  });

  app.post('/api/excalidraw/save', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      await ensureExcalidrawDir();
      const { name, elements, appState } = req.body;
      if (!name) return res.status(400).json({ error: 'Name required' });

      const filePath = safePath(getExcalidrawDir(), `${name}.excalidraw`);
      await fs.writeFile(filePath, JSON.stringify({ elements, appState }, null, 2));
      res.json({ success: true });
    } catch (e) {
      res.status(e.status || 500).json({ error: e.message });
    }
  });

  app.delete('/api/excalidraw/delete', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      const name = req.query.name;
      if (!name) return res.status(400).json({ error: 'Name required' });

      const filePath = safePath(getExcalidrawDir(), `${name}.excalidraw`);
      await fs.unlink(filePath);
      res.json({ success: true });
    } catch (e) {
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // --- Text-to-diagram: Generate Mermaid syntax from natural language ---

  app.post('/api/excalidraw/text-to-diagram', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    try {
      const openaiApiKey = getOpenAiApiKey();
      if (!openaiApiKey) {
        return res.status(503).json({
          error: 'AI features not available',
          details: 'OpenAI API key not configured'
        });
      }

      const { prompt } = req.body;
      if (!prompt || typeof prompt !== 'string') {
        return res.status(400).json({ error: 'Prompt is required' });
      }

      const systemPrompt = `You are a clear, minimal diagram architect. Transform the user's description into a simple, clean Mermaid diagram with only essential elements.

## Your Approach
1. **Identify core concepts** - Extract only the main entities and relationships
2. **Remove unnecessary details** - Omit decorative nodes, verbose labels, and tangential elements
3. **Keep it simple** - Favor clarity and readability over completeness

## Requirements
- Output ONLY valid Mermaid syntax, no markdown code blocks, no explanations
- Use clear, concise node labels (3-5 words max)
- Use subgraphs sparingly - only if they genuinely group related concepts
- Add edge labels only when they clarify the relationship
- Minimize styling - use it only for emphasis, not decoration
- Choose appropriate diagram type (flowchart graph TD/LR, sequence, state, etc.)

## Style Guide
- Create 3-8 nodes for clarity (less is more)
- Use simple, descriptive labels without jargon
- Show only the most important relationships
- One clear flow or hierarchy per diagram
- Avoid unnecessary subgraphs and styling
- Prioritize readability over visual richness

## Example: Simple vs Complex
AVOID: "Inevitable Cascade of Complexity" --> |despite best intentions| "Unforeseen Consequences"
PREFER: "Input" --> |processed by| "Algorithm"

Think: What are the 3-5 most important things to understand? Make those clear.`;

      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: prompt }
          ],
          temperature: 0.7,
          max_tokens: 2000
        })
      });

      if (!response.ok) {
        const error = await response.text();
        console.error('OpenAI API error:', error);
        return res.status(500).json({ error: 'Failed to generate diagram' });
      }

      const data = await response.json();
      const mermaid = data.choices?.[0]?.message?.content?.trim();

      if (!mermaid) {
        return res.status(500).json({ error: 'No diagram generated' });
      }

      res.json({ mermaid });
    } catch (e) {
      console.error('Text-to-diagram error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // --- Bet-to-diagram: Generate Mermaid syntax from bet documentation ---

  app.post('/api/excalidraw/bet-to-diagram', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    try {
      const openaiApiKey = getOpenAiApiKey();
      if (!openaiApiKey) {
        return res.status(503).json({
          error: 'AI features not available',
          details: 'OpenAI API key not configured'
        });
      }

      const { domain, bet, files, diagramType } = req.body;
      if (!domain || !bet) {
        return res.status(400).json({ error: 'Domain and bet are required' });
      }

      // Read bet files
      const betPath = path.join(WORKSPACE_ROOT, 'domains', domain, bet);

      // Read selected files
      const fileContents = {};
      const filesToRead = files || ['hypothesis', 'prd', 'problem_frame'];

      for (const fileName of filesToRead) {
        const filePath = path.join(betPath, `${fileName}.md`);
        try {
          fileContents[fileName] = await fs.readFile(filePath, 'utf-8');
        } catch (e) {
          // File doesn't exist, skip
        }
      }

      if (Object.keys(fileContents).length === 0) {
        return res.status(404).json({ error: 'No bet files found' });
      }

      // Get diagram-type-specific system prompt
      const systemPrompt = getBetDiagramPrompt(diagramType || 'problem-solution');

      // Construct user prompt from bet content
      let userPrompt = `Generate a ${(diagramType || 'problem-solution').replace('-', ' ')} diagram for the bet: "${bet}"\n\n`;

      if (fileContents.hypothesis) {
        userPrompt += `## Hypothesis\n${fileContents.hypothesis}\n\n`;
      }
      if (fileContents.problem_frame) {
        userPrompt += `## Problem Frame\n${fileContents.problem_frame}\n\n`;
      }
      if (fileContents.prd) {
        userPrompt += `## PRD\n${fileContents.prd}\n\n`;
      }
      if (fileContents.evidence) {
        userPrompt += `## Evidence\n${fileContents.evidence}\n\n`;
      }
      if (fileContents.status) {
        userPrompt += `## Status\n${fileContents.status}\n\n`;
      }

      userPrompt += `\nGenerate a clear, well-structured Mermaid diagram. Focus on the most important elements. Use colors and subgraphs to organize information.`;

      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4o-mini',
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          temperature: 0.7,
          max_tokens: 2000
        })
      });

      if (!response.ok) {
        const error = await response.text();
        console.error('OpenAI API error:', error);
        return res.status(500).json({ error: 'Failed to generate diagram' });
      }

      const data = await response.json();
      const mermaid = data.choices?.[0]?.message?.content?.trim();

      if (!mermaid) {
        return res.status(500).json({ error: 'No diagram generated' });
      }

      res.json({ mermaid });
    } catch (e) {
      console.error('Bet-to-diagram error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // --- Wireframe to Code: Generate HTML + CSS from canvas image ---

  app.post('/api/excalidraw/wireframe-to-code', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    try {
      const openaiApiKey = getOpenAiApiKey();
      if (!openaiApiKey) {
        return res.status(503).json({
          error: 'AI features not available',
          details: 'OpenAI API key not configured'
        });
      }

      const { image } = req.body;
      if (!image || !image.startsWith('data:image/')) {
        return res.status(400).json({ error: 'Valid base64 image is required' });
      }

      const systemPrompt = `You are an expert UI designer and frontend developer. Your job is to interpret rough wireframe sketches and transform them into polished, production-quality UI code.

## Critical: Interpret, Don't Replicate
The input is a ROUGH SKETCH — hand-drawn boxes, lines, and labels. Do NOT literally reproduce the shapes. Instead:
- **Infer the UI intent**: A box with "Test" likely means a page title or section header. Two side-by-side rectangles likely mean a sidebar + main content layout. Rectangles stacked vertically suggest a list or table.
- **Fill in realistic content**: Add plausible navigation items, metrics, table data, buttons, avatars, status badges, and other UI elements that make sense for the implied interface.
- **Apply modern design**: Use proper spacing, shadows, border-radius, color hierarchy, hover states, and typography that looks like a real SaaS product.
- **Be creative and generous**: A minimal sketch should produce a COMPLETE, rich UI. If the sketch implies a dashboard, generate a full dashboard with cards, charts placeholders, tables, nav, and user info. If it implies a form, generate a complete form with labels, validation states, and submit actions.

## Design System
- Clean, modern aesthetic (think Linear, Notion, Vercel)
- Background: #f8f9fc or white cards on light gray
- Primary text: #1f2328, secondary: #57606a, muted: #8b949e
- Accent blue: #0969da for primary actions and links
- Accent green: #1a7f37 for success, red: #cf222e for errors, amber: #bf8700 for warnings
- Border radius: 8-12px for cards, 6px for buttons, 4px for badges
- Subtle shadows: 0 1px 3px rgba(0,0,0,0.08) for cards
- Font: system-ui, -apple-system, sans-serif
- Comfortable spacing: 16-24px padding in cards, 8-12px in compact elements

## Technical Requirements
- Valid semantic HTML5 (nav, main, section, header, etc.)
- Vanilla CSS only (no frameworks)
- Flexbox and CSS Grid for layout
- Responsive-aware (use max-width, relative units where sensible)
- Clear BEM-style class names
- Include interactive affordances (hover states, transitions)

## Output Format
Return a JSON object with one key:
{
  "html": "<!DOCTYPE html><html><head><style>/* all CSS here */</style></head><body><!-- all HTML here --></body></html>"
}

The "html" value must be a COMPLETE, self-contained HTML document with CSS inlined in a <style> tag in the <head>. Include the doctype, html, head, and body tags.

IMPORTANT: Output ONLY the JSON object. No markdown fences, no explanations.`;

      // Use streaming to make generation feel faster
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');

      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          stream: true,
          messages: [
            {
              role: 'system',
              content: systemPrompt
            },
            {
              role: 'user',
              content: [
                {
                  type: 'text',
                  text: 'This is a rough wireframe sketch. Interpret the layout intent and generate a complete, polished UI with realistic content, proper navigation, data tables, metrics cards, status badges, and any other components that make sense for this type of interface. Be creative — fill in the gaps with plausible, professional content.'
                },
                {
                  type: 'image_url',
                  image_url: { url: image, detail: 'high' }
                }
              ]
            }
          ],
          max_tokens: 8000,
          temperature: 0.5
        })
      });

      if (!response.ok) {
        const error = await response.text();
        console.error('OpenAI Vision API error:', error);
        res.write(`data: ${JSON.stringify({ error: 'Failed to generate code from wireframe' })}\n\n`);
        res.end();
        return;
      }

      let fullContent = '';
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop(); // Keep incomplete line in buffer

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed || !trimmed.startsWith('data: ')) continue;
          const data = trimmed.slice(6);
          if (data === '[DONE]') continue;

          try {
            const parsed = JSON.parse(data);
            const delta = parsed.choices?.[0]?.delta?.content;
            if (delta) {
              fullContent += delta;
              res.write(`data: ${JSON.stringify({ delta })}\n\n`);
            }
          } catch {}
        }
      }

      // Parse the complete response and send final result
      fullContent = fullContent.trim();
      try {
        const cleaned = fullContent.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        const parsed = JSON.parse(cleaned);
        if (parsed.html) {
          res.write(`data: ${JSON.stringify({ done: true, html: parsed.html })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ error: 'No HTML generated' })}\n\n`);
        }
      } catch (parseError) {
        // If JSON parsing fails, the raw content might be usable HTML
        console.error('Failed to parse streamed response, attempting raw extraction');
        // Try to extract HTML from the raw content
        const htmlMatch = fullContent.match(/"html"\s*:\s*"([\s\S]*?)"\s*\}?\s*$/);
        if (htmlMatch) {
          try {
            const html = JSON.parse('"' + htmlMatch[1] + '"');
            res.write(`data: ${JSON.stringify({ done: true, html })}\n\n`);
          } catch {
            res.write(`data: ${JSON.stringify({ error: 'Invalid response format from AI' })}\n\n`);
          }
        } else {
          res.write(`data: ${JSON.stringify({ error: 'Invalid response format from AI' })}\n\n`);
        }
      }

      res.end();
    } catch (e) {
      console.error('Wireframe-to-code error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // --- Wireframe to Code: Refine generated HTML via follow-up prompt ---

  app.post('/api/excalidraw/wireframe-to-code/refine', requireAuth, rateLimiters.aiGeneration, async (req, res) => {
    try {
      const openaiApiKey = getOpenAiApiKey();
      if (!openaiApiKey) {
        return res.status(503).json({ error: 'AI features not available' });
      }

      const { currentHtml, prompt, image } = req.body;
      if (!currentHtml || !prompt) {
        return res.status(400).json({ error: 'Current HTML and prompt are required' });
      }

      const messages = [
        {
          role: 'system',
          content: `You are an expert UI designer refining generated HTML. The user has a complete HTML document (with inline CSS in a <style> tag) and wants to make changes.

Apply the user's requested changes to the HTML. Keep the same overall structure and design system but modify as requested.

## Output Format
Return a JSON object with one key:
{
  "html": "<!DOCTYPE html>...complete updated HTML document..."
}

IMPORTANT: Output ONLY the JSON object. No markdown fences, no explanations. Return the COMPLETE updated HTML document, not just the changed parts.`
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Here is the current HTML:\n\n${currentHtml}\n\nPlease make the following changes: ${prompt}`
            },
            ...(image ? [{
              type: 'image_url',
              image_url: { url: image, detail: 'low' }
            }] : [])
          ]
        }
      ];

      const response = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openaiApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          model: 'gpt-4o',
          messages,
          max_tokens: 8000,
          temperature: 0.3
        })
      });

      if (!response.ok) {
        const error = await response.text();
        console.error('OpenAI refine error:', error);
        return res.status(500).json({ error: 'Failed to refine code' });
      }

      const data = await response.json();
      const content = data.choices?.[0]?.message?.content?.trim();
      if (!content) {
        return res.status(500).json({ error: 'No refined code generated' });
      }

      let parsed;
      try {
        const cleaned = content.replace(/```json\n?/g, '').replace(/```\n?/g, '').trim();
        parsed = JSON.parse(cleaned);
      } catch (parseError) {
        console.error('Failed to parse refine response:', content);
        return res.status(500).json({ error: 'Invalid response format from AI' });
      }

      if (!parsed.html) {
        return res.status(500).json({ error: 'No HTML in refined response' });
      }

      res.json({ html: parsed.html });
    } catch (e) {
      console.error('Wireframe refine error:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // --- Shared diagrams ---

  // Share a diagram - save to workspace and commit
  app.post('/api/diagrams', requireAuth, rateLimiters.fileOps, async (req, res) => {
    try {
      await ensureSharedDiagramsDir();
      const { name, elements, appState, files } = req.body;

      if (!elements || !Array.isArray(elements)) {
        return res.status(400).json({ error: 'Elements array is required' });
      }

      // Generate unique ID
      const id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const diagramData = {
        id,
        name: name || 'Untitled',
        elements,
        appState: appState || {},
        files: files || {},
        createdAt: new Date().toISOString(),
        createdBy: req.user || 'anonymous'
      };

      const filePath = path.join(getSharedDiagramsDir(), `${id}.excalidraw`);
      await fs.writeFile(filePath, JSON.stringify(diagramData, null, 2));

      // Trigger workspace commit if in repo mode
      scheduleCommitAndPush();

      res.json({ id, url: `/diagrams?id=${id}` });
    } catch (e) {
      console.error('Failed to save shared diagram:', e);
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // Get a shared diagram
  app.get('/api/diagrams/:id', async (req, res) => {
    try {
      const { id } = req.params;
      if (!id) return res.status(400).json({ error: 'ID required' });

      const filePath = path.join(getSharedDiagramsDir(), `${id}.excalidraw`);
      const content = await fs.readFile(filePath, 'utf-8');
      res.json(JSON.parse(content));
    } catch (e) {
      if (e.code === 'ENOENT') {
        return res.status(404).json({ error: 'Diagram not found' });
      }
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

  // List shared diagrams
  app.get('/api/diagrams', async (req, res) => {
    try {
      await ensureSharedDiagramsDir();
      const files = await fs.readdir(getSharedDiagramsDir());
      const diagrams = [];

      for (const file of files) {
        if (!file.endsWith('.excalidraw')) continue;
        try {
          const content = await fs.readFile(path.join(getSharedDiagramsDir(), file), 'utf-8');
          const data = JSON.parse(content);
          diagrams.push({
            id: data.id,
            name: data.name,
            createdAt: data.createdAt,
            createdBy: data.createdBy,
            elementCount: data.elements?.length || 0
          });
        } catch {
          // Skip invalid files
        }
      }

      // Sort by creation date, newest first
      diagrams.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      res.json({ diagrams });
    } catch (e) {
      res.status(500).json({ error: sanitizeError(e) });
    }
  });

};
