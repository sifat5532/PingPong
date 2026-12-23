import * as historyService from "./history.service.js"


export async function getTransferCode(req, res) {
    const transferCode = await historyService.getTransferCode(req.loggedInUser.user_id, req.loggedInUser.device_id);
    return res.status(200).json({ user_id: req.loggedInUser.user_id, device_id: req.loggedInUser.device_id, transfer_code: transferCode })
}

export async function getData(req, res) {
    const data = await historyService.getData(req.params.transfer_code, req.validated.body);
    return res.status(200).json({ success: true, data })
}

export async function uploadData(req, res) {
    historyService.uploadData(req.params.uploadId,  req.loggedInUser.device_id, req.body);
    return res.status(200).json({ success: true, data: { message: 'uploaded' } })
}