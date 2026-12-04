<?php
header('Content-Type: application/json; charset=utf-8');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

$host = 'localhost';
$db   = 'colibri_dev_db';
$user = 'root';
$pass = '';

try {
    $pdo = new PDO(
        "mysql:host={$host};dbname={$db};charset=utf8mb4",
        $user,
        $pass,
        [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC
        ]
    );
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(['ok' => false, 'error' => 'DB_CONNECTION_ERROR']);
    exit;
}

$input   = json_decode(file_get_contents('php://input'), true) ?: [];
$action  = $_GET['action'] ?? ($input['action'] ?? 'getAll');
$payload = isset($_GET['payload']) ? (json_decode($_GET['payload'], true) ?: []) : $input;

// 1. Listar todos los certificados (para el Panel Admin)
if ($action === 'getAll') {
    $stmt = $pdo->query("SELECT codigo, dni, estudiante, programa, tipo, horas, fecha FROM certificados ORDER BY id DESC");
    echo json_encode(['ok' => true, 'certificados' => $stmt->fetchAll()]);
    exit;
}

// 2. Verificar certificado por Código o DNI (desde el formulario o escaneo QR)
if ($action === 'verify') {
    $q = strtoupper(trim($payload['query'] ?? ($_GET['query'] ?? '')));
    if ($q === '') {
        echo json_encode(['ok' => false, 'error' => 'EMPTY_QUERY']);
        exit;
    }
    $stmt = $pdo->prepare("SELECT codigo, dni, estudiante, programa, tipo, horas, fecha FROM certificados WHERE UPPER(codigo) = ? OR UPPER(dni) = ? LIMIT 1");
    $stmt->execute([$q, $q]);
    $cert = $stmt->fetch();
    echo json_encode($cert ? ['ok' => true, 'certificado' => $cert] : ['ok' => false, 'error' => 'NOT_FOUND']);
    exit;
}

// 3. Registrar o actualizar certificado desde el Panel Admin
if ($action === 'saveCert') {
    $stmt = $pdo->prepare("
        INSERT INTO certificados (codigo, dni, estudiante, programa, tipo, horas, fecha)
        VALUES (:codigo, :dni, :estudiante, :programa, :tipo, :horas, :fecha)
        ON DUPLICATE KEY UPDATE
            dni = VALUES(dni),
            estudiante = VALUES(estudiante),
            programa = VALUES(programa),
            tipo = VALUES(tipo),
            horas = VALUES(horas),
            fecha = VALUES(fecha)
    ");
    $stmt->execute([
        ':codigo'     => strtoupper(trim($payload['codigo'] ?? '')),
        ':dni'        => strtoupper(trim($payload['dni'] ?? '')),
        ':estudiante' => strtoupper(trim($payload['estudiante'] ?? '')),
        ':programa'   => trim($payload['programa'] ?? ''),
        ':tipo'       => trim($payload['tipo'] ?? 'Institucional'),
        ':horas'      => trim($payload['horas'] ?? '120 horas académicas'),
        ':fecha'      => trim($payload['fecha'] ?? date('Y-m-d'))
    ]);
    echo json_encode(['ok' => true]);
    exit;
}

// 4. Eliminar certificado
if ($action === 'deleteCert') {
    $stmt = $pdo->prepare("DELETE FROM certificados WHERE UPPER(codigo) = ?");
    $stmt->execute([strtoupper(trim($payload['codigo'] ?? ''))]);
    echo json_encode(['ok' => true]);
    exit;
}

echo json_encode(['ok' => false, 'error' => 'UNKNOWN_ACTION']);