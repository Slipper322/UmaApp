import pytest
import sys
from backend.core.logger import get_logger

logger = get_logger("TestRunner")

def main():
    try:
        logger.info("Starting automated test suite...")
        # Запуск pytest программно, ищем все файлы test_*.py в папке tests/
        exit_code = pytest.main(["-v", "tests/"])
        if exit_code == 0:
            logger.info("All tests passed successfully.")
        else:
            logger.warning(f"Tests finished with exit code: {exit_code}")
        sys.exit(exit_code)
    except Exception as e:
        logger.critical(f"Failed to run tests: {str(e)}", exc_info=True)
        sys.exit(1)

if __name__ == "__main__":
    main()