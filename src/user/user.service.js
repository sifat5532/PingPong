import * as userRepo from "./user.repository.js";

export async function searchUsers(socket, { query, limit }) {
    const users = await userRepo.searchUsers({
        requester_id: socket.session.user_id,
        query,
        limit,
    });
    return { users };
}