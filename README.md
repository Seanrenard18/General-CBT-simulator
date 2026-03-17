# CBT Exam Frontend

A clean, responsive HTML5 + CSS3 + Vanilla JavaScript frontend for the Operating System HND 1 CBT exam system.

## Overview

This frontend connects to a Node.js/Express backend API that enforces all exam rules:

- 20-minute exam duration
- Server-side time enforcement
- Single submission only
- No score display

## Files

### 1. **index.html** - Start Page

Student entry point with name and matric number input.

- Input validation
- Calls `POST /api/exam/start`
- Stores sessionId in sessionStorage
- Redirects to exam.html

### 2. **exam.html** - Main Exam Page

Primary exam interface with questions, options, timer, and navigation.

- 30 questions displayed one at a time
- Question navigator sidebar (30-question grid)
- Timer showing remaining time (MM:SS format)
- Previous/Next navigation buttons
- Radio button options (A, B, C, D)
- Progress bar showing completion
- Submit button to end exam

### 3. **submitted.html** - Confirmation Page

Success page after exam submission.

- Confirmation message
- No score display (intentional)
- Return to home button
- Clears session data

### 4. **style.css** - Styling

- Blue academic theme (gradient: #667eea → #764ba2)
- Mobile-responsive design
- Clean, professional CBT layout
- Animated transitions
- Progress indicators

### 5. **exam.js** - Main Exam Logic

Core JavaScript for exam page functionality:

- Session validation and loading
- Question display and navigation
- Timer management (updates every second)
- Answer saving to backend
- Question grid interaction
- Auto-submit on timeout
- Answer state tracking

**Key Functions:**

- `validateSessionAndLoadExam()` - Check session and load questions
- `displayQuestion(index)` - Show specific question
- `setupNavigation()` - Setup click handlers
- `saveAnswerToBackend()` - POST answer to backend
- `startTimer()` - Initialize countdown
- `submitExam()` - Submit and redirect

### 6. **app.js** - Global Utilities

Helper functions and configuration.

**Utilities:**

- `apiCall()` - Generic API wrapper
- `formatTime()` - Convert seconds to MM:SS
- `isExamActive()` - Check if session exists
- `clearExamSession()` - Remove session storage

## How It Works

### Start Exam Flow

```
1. Student enters name + matric
2. Frontend calls POST /api/exam/start
3. Backend returns sessionId, questions, timeRemaining
4. Frontend stores sessionId in sessionStorage
5. Frontend redirects to exam.html
```

### Exam Flow

```
1. Load exam.html
2. Validate session with GET /api/exam/status
3. If allowed: Display first question
4. Student selects answer → POST /api/exam/answer
5. Student navigates questions
6. Timer counts down (server time source)
7. Submit button OR timer expires → POST /api/exam/submit
8. Redirect to submitted.html
```

### Key Features

#### ✅ Display-Only Timer

- Time comes from backend response
- No client-side manipulation
- Auto-submit when reaches zero
- Color changes: Orange at 5 min, Red at 1 min

#### ✅ Answer Persistence

- Answers saved to backend on selection
- Can change answer before submit
- Previous answers are restored when navigating back

#### ✅ Question Navigation

- Previous/Next buttons
- Question grid (30-button sidebar)
- Visual indicators: Current (blue), Answered (green)
- Progress bar

#### ✅ Session Persistence

- SessionId stored in sessionStorage
- Survives browser refresh
- Validated on page load
- Prevents exam reset

#### ✅ Score Hiding

- Student never sees score
- Submit response: `{ "status": "submitted" }`
- Lecturer views results via separate backend endpoint

## API Integration

### Endpoints Called

```javascript
// 1. Start exam
POST /api/exam/start
body: { "name": "...", "matric": "..." }
response: { sessionId, timeRemaining, questions[] }

// 2. Check session status
GET /api/exam/status?sessionId=UUID
response: { allowed: true/false, timeRemaining, message? }

// 3. Save answer
POST /api/exam/answer
body: { sessionId, questionId, selectedOption }
response: { status: "answer saved" }

// 4. Submit exam
POST /api/exam/submit
body: { sessionId }
response: { status: "submitted" }
```

## Browser Requirements

- Modern browser with ES6 support
- Fetch API support
- sessionStorage support
- CSS Grid and Flexbox support

Works on:

- Chrome 60+
- Firefox 60+
- Safari 12+
- Edge 79+

## Mobile Responsiveness

The layout adjusts for smaller screens:

- Exam header: Stacks vertically
- Question navigator: Moves below content on tablets
- Button layout: Responsive sizing
- Questions grid: Adjusts columns

## CORS Configuration

The frontend expects CORS enabled on backend:

```
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, POST, OPTIONS
Access-Control-Allow-Headers: Content-Type
```

Backend already configured with `cors` package.

## Testing

### Local Testing

```bash
# Backend running on http://localhost:3000
# Frontend served on http://localhost:8000 (or any static server)

# Serve frontend
cd frontend
python -m http.server 8000

# Visit http://localhost:8000
```

### Test Credentials

```
Name: Test Student
Matric: HND/2024/001
```

## Session Storage

Data stored in sessionStorage:

- `sessionId` - Exam session identifier

Cleared on:

- Exam submission
- Page navigation to submitted.html
- User logout/new session

## Error Handling

Graceful error handling:

- Invalid session → Redirect to start
- API errors → User-friendly messages
- Network errors → Retry capable
- Timeout → Auto-submit

## No Backend Logic in Frontend

⚠️ Important Design Decisions:

- ❌ No score calculation on frontend
- ❌ No question answer keys on frontend
- ❌ No authentication logic
- ❌ No permanent data storage
- ✅ All validation done on backend
- ✅ Backend is source of truth

## Future Enhancements

- Add question bookmarking
- Add notes per question
- Review mode before final submit
- Proctoring indicators
- Camera/mic access checks

---

**Note:** This is a frontend reference. For score viewing and exam management, see the backend documentation.
