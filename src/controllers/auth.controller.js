import * as authService from "../services/auth.service.js"


export async function register(req , res){
    const user = await authService.register(req.validated.body);
    res.status(201).json({ data: user});
}

export async function login(req, res) {
  
    const user = await authService.login(req.validated.body);

    res.status(200).json({ message: 'logged in', ...user });

}