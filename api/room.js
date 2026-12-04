import { handleRoomRequest } from '../server/handler.js';

// Shared wheel state for everyone in the same Discord Activity instance.
export function GET(request) {
  return handleRoomRequest(request);
}

export function POST(request) {
  return handleRoomRequest(request);
}
