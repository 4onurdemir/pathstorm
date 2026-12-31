<?php
/**
 * Driver loop for PHP. Copy this file next to your own driver.php, which looks like this:
 *
 *   require __DIR__ . '/pathstorm.php';
 *   pathstorm_drive([
 *     'reset'   => function () { ... put the database in the map's start state ... },
 *     'observe' => function () { return ['stock' => 1]; },   // read the real state, committed data only
 *     'sql'     => function (string $q) { ... run $q on the code's own connection ... },
 *     'steps'   => ['buy' => fn () => buy(1)],               // call the real code, return true or false
 *   ]);
 *
 * A step returns what the code answered. It must not work out what the map expects.
 * An exception is reported as "could not compare", never as a refusal.
 * In the code under test, pathstorm_point('name') marks a point that is not a database statement.
 */
function pathstorm_send(array $message): void
{
    fwrite(STDOUT, "\n" . json_encode($message, JSON_THROW_ON_ERROR | JSON_PRESERVE_ZERO_FRACTION) . "\n");
    fflush(STDOUT);
}

function pathstorm_point(string $name): void
{
    global $pathstorm_id;
    if ($pathstorm_id === null) return;
    pathstorm_send(['id' => $pathstorm_id, 'at' => $name]);
    fgets(STDIN);
}

function pathstorm_drive(array $driver): void
{
    global $pathstorm_id;
    ini_set('display_errors', 'stderr');
    // The project's own output goes to stderr, so it cannot be mistaken for an answer.
    ob_start(function (string $text) { fwrite(STDERR, $text); return ''; }, 1);
    while (($line = fgets(STDIN)) !== false) {
        $ask = json_decode($line, true, 512, JSON_THROW_ON_ERROR);
        $answer = ['id' => $ask['id']];
        try {
            switch ($ask['call']) {
                case 'hello':
                    if (isset($driver['sql'])) $driver['sql']($ask['sql']);
                    $answer['steps'] = array_map('strval', array_keys($driver['steps']));
                    break;
                case 'reset':
                    $driver['reset']();
                    $answer['ok'] = true;
                    break;
                case 'observe':
                    $answer['state'] = (object) $driver['observe']();
                    break;
                case 'step':
                    $pathstorm_id = $ask['id'];
                    $answer['accepted'] = $driver['steps'][$ask['step']]();
                    break;
            }
        } catch (Throwable $e) {
            $answer = ['id' => $ask['id'], 'error' => get_class($e) . ': ' . $e->getMessage()];
        }
        $pathstorm_id = null;
        pathstorm_send($answer);
    }
}
