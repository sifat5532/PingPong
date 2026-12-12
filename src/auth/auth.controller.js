import * as authService from "./auth.service.js"


export async function register(req, res) {
    const user = await authService.register(req.validated.body);
    res.status(201).json({ success: true, data: user });
}

export async function login(req, res) {
    const user = await authService.login(req.validated.body);
    res.status(200).json({ success: true, data: { message: 'logged in', ...user } });
}

export async function refreshToken(req, res) {
    const tokens = await authService.refreshToken(req.validated.body);
    res.status(200).json({ success: true, data: tokens });
}

export async function logout(req, res) {
    await authService.logout(req.validated.body , req);
    res.status(200).json({ success: true, data: {message: 'logged out'} });
}