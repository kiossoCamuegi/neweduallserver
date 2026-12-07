const multer = require('multer');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const ExecuteQuery = require("../Functions/ExecuteQuery");

const GetSpecificFiles = async (req, res) => {
    try {
        const { CODE } = req.params;
        const query = 'SELECT * FROM eduall_files WHERE ed_file_deleted = 0 AND ed_file_code = ?';
        const PARAMS = [CODE];
        const rows = await ExecuteQuery(res, query, PARAMS, true, { db: "eduall_files", type: "select", data: req });
        res.status(200).json(rows);
    } catch (error) {
        res.status(500).json({ success: false, message: "Falha ao buscar arquivos específicos!", error: error.message });
    }
};

const RegisterFile = async (req, res) => {
    try {
        const signature = fs.readFileSync(req.file.path).subarray(0, 8);
        const extension = path.extname(req.file.path).toLowerCase();
        const valid = (
            (extension === '.pdf' && signature.subarray(0, 5).equals(Buffer.from('%PDF-')))
            || (extension === '.png' && signature.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
            || (['.jpg', '.jpeg'].includes(extension) && signature[0] === 0xff && signature[1] === 0xd8)
            || (extension === '.webp' && signature.subarray(0, 4).toString() === 'RIFF')
            || (['.xlsx', '.docx'].includes(extension) && signature.subarray(0, 2).toString() === 'PK')
        );
        if (!valid) {
            fs.unlinkSync(req.file.path);
            return res.status(415).json({ success: false, message: "Tipo de arquivo inválido." });
        }
        const query = `INSERT INTO eduall_files(ed_file_name, ed_file_code, ed_file_size, ed_file_type, 
        ed_file_extension, ed_file_type_of_use, ed_file_institute_code) VALUES(?,?,?,?,?,?,?)`;
        const PARAMS = [req.file.path, req.body.file_code, req.body.file_size, req.body.file_type,
            req.body.file_extension, req.body.file_use, req.session.user.eduall_user_session_curentinstitute];
        const result = await ExecuteQuery(res, query, PARAMS, false, { db: "eduall_files", type: "insert", data: req });

        console.log("Ficheiro adicionado ao portal !!!")
        res.status(200).json(result);
    } catch (error) {
        console.log("error ao adicionar ficheiro = ", error)
        res.status(500).json({ success: false, message: "Falha ao registrar o arquivo!", error: error.message });
    }
};
 

const FileDelete = async (req, res) => {
    try {
        const { ID } = req.params;
        const query = `UPDATE eduall_files SET ed_file_deleted = 1
        WHERE ed_file_deleted = 0 AND ed_file_id = ? AND ed_file_institute_code = ?`;
        const PARAMS = [ID, req.session.user.eduall_user_session_curentinstitute];
        const result = await ExecuteQuery(res, query, PARAMS, false, { db: "eduall_fines", type: "update", data: req });
        res.status(200).json({ success: true, message: "Ficheiro deletado com sucesso!", data: result });
    } catch (error) {
        res.status(500).json({ success: false, message: "Falha ao deletar a ficheiro !", error:error.message });
    }
};
 

const storage = multer.diskStorage({
    destination: 'assets',
    filename: (req, file, cb) => {
        const extension = path.extname(file.originalname).toLowerCase();
        return cb(null, `eduall_${Date.now()}_${crypto.randomBytes(16).toString('hex')}${extension}`);
    }
});

const uploadFiles = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter: (_req, file, cb) => {
        const extension = path.extname(file.originalname).toLowerCase();
        const allowed = {
            '.pdf': ['application/pdf'],
            '.png': ['image/png'],
            '.jpg': ['image/jpeg'],
            '.jpeg': ['image/jpeg'],
            '.webp': ['image/webp'],
            '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
            '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        };
        return allowed[extension]?.includes(file.mimetype)
            ? cb(null, true)
            : cb(Object.assign(new Error('UNSUPPORTED_UPLOAD_TYPE'), { code: 'UNSUPPORTED_UPLOAD_TYPE' }));
    },
}).single('file_name');

module.exports = { GetSpecificFiles, RegisterFile, uploadFiles , FileDelete};
