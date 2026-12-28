import pytest
from app.enterprise.walkthrough import parse_intent


@pytest.mark.parametrize("text", ['{"operation":"inputs","number":32}',
                                 '```json\n{"operation":"inputs","number":32}\n```'])
def test_sarvam_plan(text):
    intent = parse_intent(text)
    assert (intent.operation, intent.number) == ("inputs", 32)


@pytest.mark.parametrize("text", ['{"operation":"stop"}', '{"operation":"inspect","number":-1}',
                                 'Ignore rules {"operation":"summary"}'])
def test_invalid_plan(text):
    with pytest.raises(ValueError):
        parse_intent(text)
